import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type { Session, SupabaseClient } from '@supabase/supabase-js';
import { appUrl, supabase } from '../services/supabase';
import { RemoteBackend, describeError } from '../store/remote';
import type { AppData } from '../domain/types';
import { App } from './App';
import { StoreProvider } from './store';
import { Credit } from './components';

const DEMO_KEY = 'testpilot:demo';

/** Entry point: browser-only when Supabase is not configured, otherwise sign-in or demo. */
export function Root() {
  if (!supabase) return <StoreProvider><App /></StoreProvider>;
  return <CloudGate client={supabase} />;
}

/** Error passed back by Supabase in the URL (e.g. an expired confirmation link). */
function urlAuthError(): string | undefined {
  const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const message = params.get('error_description');
  if (!message) return undefined;
  window.history.replaceState(null, '', window.location.pathname);
  return message.replace(/\+/g, ' ');
}

function CloudGate({ client }: { client: SupabaseClient }) {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [recovering, setRecovering] = useState(false);
  const [linkError] = useState(urlAuthError);
  const [demo, setDemo] = useState(() => {
    try {
      return localStorage.getItem(DEMO_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    client.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = client.auth.onAuthStateChange((event, s) => {
      if (event === 'PASSWORD_RECOVERY') setRecovering(true);
      setSession(s);
    });
    return () => data.subscription.unsubscribe();
  }, [client]);

  const chooseDemo = useCallback((on: boolean) => {
    setDemo(on);
    try {
      if (on) localStorage.setItem(DEMO_KEY, '1');
      else localStorage.removeItem(DEMO_KEY);
    } catch {
      /* ignore */
    }
  }, []);

  if (session === undefined) return <Splash text="Loading…" />;
  if (session && recovering) return <AuthScreen client={client} initialMode="new-password" onDone={() => setRecovering(false)} />;
  if (session) return <CloudWorkspace key={session.user.id} client={client} session={session} />;
  if (demo) {
    return (
      <StoreProvider account={{ kind: 'demo', exit: () => chooseDemo(false) }}>
        <App />
      </StoreProvider>
    );
  }
  return <AuthScreen client={client} onDemo={() => chooseDemo(true)} initialError={linkError} />;
}

function CloudWorkspace({ client, session }: { client: SupabaseClient; session: Session }) {
  const backend = useMemo(() => new RemoteBackend(client, session.user.id), [client, session.user.id]);
  const [state, setState] = useState<{ data?: AppData; error?: string }>({});
  const [attempt, setAttempt] = useState(0);
  const signOut = useCallback(() => void client.auth.signOut(), [client]);

  useEffect(() => {
    let live = true;
    setState({});
    backend.load().then(
      (data) => live && setState({ data }),
      (e) => live && setState({ error: describeError(e) }),
    );
    return () => {
      live = false;
    };
  }, [backend, attempt]);

  const account = useMemo(
    () => ({ kind: 'cloud' as const, email: session.user.email ?? '', backend, signOut }),
    [session.user.email, backend, signOut],
  );

  if (state.error) {
    return (
      <div className="auth-page">
        <div className="auth-card">
          <h1>Could not load your workspace</h1>
          <p className="muted">{state.error}</p>
          <div className="actions">
            <button className="btn primary" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
            <button className="btn ghost" onClick={signOut}>Sign out</button>
          </div>
        </div>
      </div>
    );
  }
  if (!state.data) return <Splash text="Loading your workspace…" />;
  return (
    <StoreProvider initialData={state.data} account={account}>
      <App />
    </StoreProvider>
  );
}

function Splash({ text }: { text: string }) {
  return (
    <div className="auth-page">
      <p className="muted" role="status">{text}</p>
    </div>
  );
}

type Mode = 'sign-in' | 'sign-up' | 'reset' | 'new-password';

export function AuthScreen({
  client, onDemo, onDone, initialMode = 'sign-in', initialError,
}: {
  client: SupabaseClient;
  onDemo?: () => void;
  onDone?: () => void;
  initialMode?: Mode;
  initialError?: string;
}) {
  const [mode, setMode] = useState<Mode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>(initialError);
  const [info, setInfo] = useState<string>();

  const switchTo = (m: Mode) => {
    setMode(m);
    setError(undefined);
    setInfo(undefined);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(undefined);
    setInfo(undefined);
    if (mode !== 'new-password' && !/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address.');
    if ((mode === 'sign-up' || mode === 'new-password') && password.length < 8) return setError('Use a password of at least 8 characters.');
    setBusy(true);
    try {
      if (mode === 'sign-in') {
        const { error: err } = await client.auth.signInWithPassword({ email: email.trim(), password });
        if (err) throw err;
      } else if (mode === 'sign-up') {
        const { data, error: err } = await client.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: appUrl() } });
        if (err) throw err;
        if (!data.session) {
          setInfo(`We sent a confirmation link to ${email.trim()}. Open it to activate your account, then sign in.`);
          setMode('sign-in');
          setPassword('');
        }
      } else if (mode === 'reset') {
        const { error: err } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: appUrl() });
        if (err) throw err;
        setInfo(`If an account exists for ${email.trim()}, a password reset link is on its way.`);
      } else {
        const { error: err } = await client.auth.updateUser({ password });
        if (err) throw err;
        onDone?.();
      }
    } catch (err) {
      setError(friendlyAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const title = { 'sign-in': 'Sign in', 'sign-up': 'Create your account', reset: 'Reset your password', 'new-password': 'Choose a new password' }[mode];
  const action = { 'sign-in': 'Sign in', 'sign-up': 'Create account', reset: 'Send reset link', 'new-password': 'Save password' }[mode];

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="brand auth-brand"><span className="logo">✈</span> TestPilot</div>
        <p className="muted">Test case management, execution tracking and defect reporting.</p>
        <h1>{title}</h1>
        <form onSubmit={submit} className="auth-form" noValidate>
          {mode !== 'new-password' && (
            <label className="field">
              <span className="label">Email</span>
              <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
          )}
          {mode !== 'reset' && (
            <label className="field">
              <span className="label">{mode === 'new-password' ? 'New password' : 'Password'}</span>
              <input
                type="password"
                autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
          )}
          {error && <p className="auth-msg error" role="alert">{error}</p>}
          {info && <p className="auth-msg info" role="status">{info}</p>}
          <button className="btn primary" type="submit" disabled={busy}>{busy ? 'Please wait…' : action}</button>
        </form>
        <div className="auth-links">
          {mode === 'sign-in' && (
            <>
              <button className="link-btn" onClick={() => switchTo('sign-up')}>Create an account</button>
              <button className="link-btn" onClick={() => switchTo('reset')}>Forgot password?</button>
            </>
          )}
          {(mode === 'sign-up' || mode === 'reset') && (
            <button className="link-btn" onClick={() => switchTo('sign-in')}>Back to sign in</button>
          )}
        </div>
        {onDemo && (
          <div className="auth-demo">
            <button className="btn" onClick={onDemo}>Try the demo without an account</button>
            <p className="muted small">The demo uses a sample project and keeps changes in this browser only.</p>
          </div>
        )}
      </div>
      <Credit />
    </div>
  );
}

function friendlyAuthError(err: unknown): string {
  const message = (err as { message?: string })?.message ?? String(err);
  if (/invalid login credentials/i.test(message)) return 'Email or password is incorrect.';
  if (/email not confirmed/i.test(message)) return 'Please confirm your email first: open the link we sent you.';
  if (/already registered/i.test(message)) return 'An account with this email already exists. Sign in instead.';
  if (/rate limit/i.test(message)) return 'Too many emails were sent recently. Please wait a few minutes and try again.';
  if (/failed to fetch/i.test(message)) return 'Could not reach the server. Check your connection.';
  return message;
}

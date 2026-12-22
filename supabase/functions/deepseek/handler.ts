// DeepSeek relay for TestPilot. Holds each user's DeepSeek API key on the server and makes
// exactly one chat completion per "generate" request; it does nothing else with DeepSeek
// (no key checks, no follow-up calls). The reply is streamed straight back to the browser
// as DeepSeek writes it, so test cases appear as they are written and the request never
// sits idle. Plain TypeScript with its dependencies passed in, so it can be tested outside Deno.

export interface KeyRecord {
  hint: string;
  updatedAt: string;
}

export interface Deps {
  /** The signed-in user for a bearer token, or null. */
  getUser(token: string): Promise<{ id: string } | null>;
  getKey(userId: string): Promise<string | null>;
  keyInfo(userId: string): Promise<KeyRecord | null>;
  saveKey(userId: string, key: string, hint: string): Promise<void>;
  removeKey(userId: string): Promise<void>;
  fetch: typeof fetch;
  model?: string;
  /** Milliseconds to let one generation run (the hosting platform may stop it sooner). */
  timeoutMs?: number;
}

export const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';
export const MAX_PROMPT_CHARS = 200_000;
export const KEY_PATTERN = /^sk-[A-Za-z0-9_-]{16,200}$/;

export const SYSTEM_PROMPT =
  'You are a senior QA engineer who writes clear, thorough manual test cases. ' +
  'You only write test cases for the requirements in the PRD you are given, never for anything outside it. ' +
  'You reply with a single JSON object and nothing else.';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
const fail = (error: string, status: number) => json({ error }, status);

export const keyHint = (key: string) => `sk-…${key.slice(-4)}`;

/** A readable message for a DeepSeek error response. */
export function deepseekError(status: number, detail: string): string {
  if (status === 401) return 'DeepSeek rejected the API key. Check it in your DeepSeek account and save it again.';
  if (status === 402) return 'Your DeepSeek account has no balance left. Top it up on platform.deepseek.com and try again.';
  if (status === 429) return 'DeepSeek is rate-limiting requests. Wait a minute and try again.';
  if (status === 400 || status === 422) return `DeepSeek could not process the request${detail ? `: ${detail}` : ''}.`;
  if (status >= 500) return 'DeepSeek is having problems right now. Try again in a few minutes.';
  return `DeepSeek returned an error (${status})${detail ? `: ${detail}` : ''}.`;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return fail('Use POST', 405);

  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const user = token ? await deps.getUser(token).catch(() => null) : null;
  if (!user) return fail('Sign in to use AI generation', 401);

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return fail('The request was not valid JSON', 400);
  }

  switch (body.action) {
    case 'status': {
      const info = await deps.keyInfo(user.id);
      return json({ hasKey: !!info, hint: info?.hint ?? '', updatedAt: info?.updatedAt ?? '' });
    }
    case 'save-key': {
      const key = typeof body.key === 'string' ? body.key.trim() : '';
      if (!KEY_PATTERN.test(key)) return fail('That does not look like a DeepSeek API key. It starts with "sk-".', 400);
      await deps.saveKey(user.id, key, keyHint(key));
      return json({ hasKey: true, hint: keyHint(key) });
    }
    case 'remove-key': {
      await deps.removeKey(user.id);
      return json({ hasKey: false, hint: '' });
    }
    case 'generate': {
      const prompt = typeof body.prompt === 'string' ? body.prompt : '';
      if (!prompt.trim()) return fail('Nothing to generate from', 400);
      if (prompt.length > MAX_PROMPT_CHARS) return fail('The PRD is too long to send in one request. Split it into smaller PRDs.', 413);
      const key = await deps.getKey(user.id);
      if (!key) return fail('Add your DeepSeek API key first', 400);

      let res: Response;
      try {
        res = await deps.fetch(DEEPSEEK_URL, {
          method: 'POST',
          headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: deps.model ?? 'deepseek-chat',
            messages: [
              { role: 'system', content: SYSTEM_PROMPT },
              { role: 'user', content: prompt },
            ],
            response_format: { type: 'json_object' },
            temperature: 0.7,
            max_tokens: 8192,
            stream: true,
            stream_options: { include_usage: true },
          }),
          // Stops DeepSeek when the user presses Stop or closes the page, or after the time limit.
          signal: AbortSignal.any([req.signal, AbortSignal.timeout(deps.timeoutMs ?? 390_000)]),
        });
      } catch (e) {
        const timedOut = (e as Error)?.name === 'TimeoutError' || (e as Error)?.name === 'AbortError';
        return fail(timedOut ? 'DeepSeek took too long to answer. Try again, or ask for fewer test cases.' : 'Could not reach DeepSeek. Try again in a moment.', 504);
      }
      if (!res.ok) {
        let detail = '';
        try {
          const err = (await res.json()) as { error?: { message?: string } };
          detail = String(err?.error?.message ?? '').slice(0, 300);
        } catch {
          /* no body */
        }
        return fail(deepseekError(res.status, detail), 502);
      }
      if (!res.body) return fail('DeepSeek returned an empty reply. Try again.', 502);
      // Server-sent events from DeepSeek, passed through unchanged.
      return new Response(res.body, {
        status: 200,
        headers: { ...CORS, 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' },
      });
    }
    default:
      return fail('Unknown action', 400);
  }
}

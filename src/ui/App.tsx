import { useEffect, useState } from 'react';
import { saveProject } from '../store/operations';
import { useStore } from './store';
import { Modal, TextArea, TextInput } from './components';
import { Overview } from './pages/Overview';
import { TestCases } from './pages/TestCases';
import { Execution } from './pages/Execution';
import { Defects } from './pages/Defects';
import { Reports } from './pages/Reports';
import { Activity } from './pages/Activity';
import { Requirements } from './pages/Requirements';
import { ImportCases } from './ImportCases';
import type { ValidationErrors } from '../domain/validation';
import { DEFAULT_ENVIRONMENTS } from '../domain/types';
import { envName, envPosition, isReleased } from '../domain/environments';
import { EnvSwitcher, StageSteps } from './Pipeline';
import { ProjectPicker } from './ProjectPicker';

export const PAGES = [
  { key: 'overview', label: 'Overview', icon: '▦' },
  { key: 'requirements', label: 'Requirements', icon: '▤' },
  { key: 'cases', label: 'Test Cases', icon: '☰' },
  { key: 'execution', label: 'Test Execution', icon: '▶' },
  { key: 'defects', label: 'Defects', icon: '✱' },
  { key: 'reports', label: 'Reports', icon: '⇩' },
  { key: 'activity', label: 'Activity log', icon: '⏱' },
] as const;
export type PageKey = (typeof PAGES)[number]['key'];

/** Cross-page navigation with optional context (e.g. open a specific test case). */
export interface NavTarget {
  page: PageKey;
  caseId?: string;
  defectId?: string;
}

const pageFromHash = (): PageKey => {
  const key = window.location.hash.replace(/^#\/?/, '');
  return (PAGES.find((p) => p.key === key)?.key ?? 'overview') as PageKey;
};

export function App() {
  const { data, project, projectId, setProjectId, toasts, dismiss, account, saving } = useStore();
  const [page, setPage] = useState<PageKey>(pageFromHash);
  const [focus, setFocus] = useState<NavTarget | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  // After signing in, start on the project picker (like choosing a profile).
  const [picking, setPicking] = useState(() => !!account);

  useEffect(() => {
    const onHash = () => setPage(pageFromHash());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigate = (t: NavTarget) => {
    setFocus(t);
    setPage(t.page);
    window.history.replaceState(null, '', `#/${t.page}`);
  };

  const body = !project ? (
    <div className="welcome">
      <h1>Welcome to TestPilot</h1>
      <p>Create a test project to start organising test cases, recording executions and tracking defects.</p>
      <div className="actions" style={{ justifyContent: 'center' }}>
        <button className="btn primary" onClick={() => setCreating(true)}>Create your first project</button>
        <button className="btn" onClick={() => setImporting(true)}>Import test cases from a file / AI</button>
      </div>
    </div>
  ) : page === 'overview' ? <Overview navigate={navigate} onNewProject={() => setCreating(true)} />
    : page === 'cases' ? <TestCases navigate={navigate} focus={focus?.page === 'cases' ? focus : null} />
    : page === 'execution' ? <Execution navigate={navigate} focus={focus?.page === 'execution' ? focus : null} />
    : page === 'defects' ? <Defects navigate={navigate} focus={focus?.page === 'defects' ? focus : null} />
    : page === 'activity' ? <Activity />
    : page === 'requirements' ? <Requirements navigate={navigate} />
    : <Reports />;

  const modals = (
    <>
      {creating && <ProjectForm onClose={() => setCreating(false)} onSaved={() => { setPicking(false); navigate({ page: 'overview' }); }} onImport={() => { setCreating(false); setImporting(true); }} />}
      {importing && <ImportCases startNew onClose={() => setImporting(false)} onDone={() => { setPicking(false); navigate({ page: 'cases' }); }} />}
      <div className="toasts" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className={`toast ${t.kind}`} onClick={() => dismiss(t.id)}>{t.text}</div>
        ))}
      </div>
    </>
  );

  if (picking) {
    return (
      <>
        <ProjectPicker onOpen={() => { setPicking(false); navigate({ page: 'overview' }); }} onNew={() => setCreating(true)} onImport={() => setImporting(true)} />
        {modals}
      </>
    );
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><span className="logo">✈</span> TestPilot</div>
        <label className="project-picker">
          <span>Project</span>
          <select value={projectId} onChange={(e) => setProjectId(e.target.value)} aria-label="Current project">
            {data.projects.length === 0 && <option value="">No projects</option>}
            {data.projects.map((p) => <option key={p.id} value={p.id}>{p.name} · {isReleased(p) ? `✓ Released (${envName(p, p.currentEnvId)})` : envName(p, p.currentEnvId)}</option>)}
          </select>
        </label>
        {project && <StageSteps project={project} compact />}
        <EnvSwitcher />
        <div className="sidebar-project-actions">
          <button className="btn ghost small" onClick={() => setPicking(true)}>⊞ All projects</button>
          <button className="btn ghost small new-project" onClick={() => setCreating(true)}>+ New project</button>
        </div>
        <nav aria-label="Main">
          {PAGES.map((p) => (
            <a key={p.key} href={`#/${p.key}`} className={page === p.key ? 'active' : ''} aria-current={page === p.key ? 'page' : undefined} onClick={() => setFocus(null)}>
              <span className="nav-icon" aria-hidden="true">{p.icon}</span>{p.label}
            </a>
          ))}
        </nav>
        <AccountBox account={account} saving={saving} />
      </aside>
      <main className="content">{body}</main>
      {modals}
    </div>
  );
}

function AccountBox({ account, saving }: { account: ReturnType<typeof useStore>['account']; saving: boolean }) {
  if (!account) return <div className="sidebar-foot">Data is stored locally in this browser.</div>;
  if (account.kind === 'demo') {
    return (
      <div className="account">
        <div className="account-mode">Demo mode</div>
        <div className="account-note">Changes stay in this browser.</div>
        <button className="btn small" onClick={account.exit}>Sign in to save your work</button>
      </div>
    );
  }
  return (
    <div className="account">
      <div className="account-email" title={account.email}>{account.email}</div>
      <div className="account-note" role="status">{saving ? 'Saving…' : 'All changes saved'}</div>
      <button className="btn small" onClick={account.signOut}>Sign out</button>
    </div>
  );
}

export function ProjectForm({ onClose, editId, onImport, onSaved }: { onClose: () => void; editId?: string; onImport?: () => void; onSaved?: (id: string) => void }) {
  const { data, apply, setProjectId } = useStore();
  const existing = data.projects.find((p) => p.id === editId);
  const [name, setName] = useState(existing?.name ?? '');
  const [description, setDescription] = useState(existing?.description ?? '');
  const [qaEngineer, setQaEngineer] = useState(existing?.qaEngineer ?? '');
  const [modules, setModules] = useState(existing?.modules.join(', ') ?? '');
  const [envs, setEnvs] = useState((existing?.environments ?? DEFAULT_ENVIRONMENTS).map((e) => e.name).join(', '));
  const lockedEnvs = existing ? existing.environments.slice(0, envPosition(existing).index + 1).map((e) => e.name) : [];
  const [errors, setErrors] = useState<ValidationErrors>({});

  const submit = () => {
    const r = apply(
      (d) => saveProject(d, { ...existing, name, qaEngineer, description, modules: modules.split(',') }, envs.split(',')),
      existing ? 'Project updated' : 'Project created',
    );
    if (r.errors) return setErrors(r.errors);
    if (!existing && r.id) setProjectId(r.id);
    onClose();
    if (r.id) onSaved?.(r.id);
  };

  return (
    <Modal
      title={existing ? 'Edit project' : 'New test project'}
      onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}>{existing ? 'Save project' : 'Create project'}</button></>}
    >
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <TextInput label="Project name" value={name} onChange={setName} error={errors.name} required wide />
        <TextInput label="QA engineer" value={qaEngineer} onChange={setQaEngineer} error={errors.qaEngineer} required wide placeholder="Full name of the QA engineer responsible" hint="Shown on every report and used as the default tester name." />
        <TextArea label="Description" value={description} onChange={setDescription} placeholder="Scope, release, environments, test approach…" />
        <TextInput label="Modules / features" value={modules} onChange={setModules} placeholder="e.g. Login, Checkout, Payments API" wide />
        <TextInput
          label="Environments, in order"
          value={envs}
          onChange={setEnvs}
          error={errors.environments}
          placeholder="e.g. Dev, UAT, Production"
          hint={lockedEnvs.length ? `The project moves through these in order. ${lockedEnvs.join(', ')} already ${lockedEnvs.length > 1 ? 'have' : 'has'} results, so ${lockedEnvs.length > 1 ? 'they' : 'it'} can be renamed but not removed.` : 'The project moves through these in order; the last one is production.'}
          wide
        />
        {!existing && onImport && (
          <p className="hint wide">
            Already have test cases? <button type="button" className="link" onClick={onImport}>Create the project from a file or AI output</button> (CSV, Excel or JSON).
          </p>
        )}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

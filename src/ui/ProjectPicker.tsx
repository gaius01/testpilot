import { useMemo } from 'react';
import { OPEN_DEFECT_STATUSES, type Project } from '../domain/types';
import { envName, isReleased } from '../domain/environments';
import { useStore } from './store';
import { Credit } from './components';

/** Two letters for a project's tile, e.g. "ShopEase Web Store" -> "SW". */
export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return '?';
  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}

// Hand-picked gradients that all read well with white initials.
const GRADIENTS = [
  ['#2563eb', '#7c3aed'], ['#0ea5e9', '#2563eb'], ['#10b981', '#0e7490'], ['#f59e0b', '#ef4444'],
  ['#ec4899', '#8b5cf6'], ['#14b8a6', '#22c55e'], ['#f97316', '#db2777'], ['#6366f1', '#06b6d4'],
];

/** The same project always gets the same colour. */
export function tileGradient(id: string): string {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = GRADIENTS[h % GRADIENTS.length];
  return `linear-gradient(135deg, ${a}, ${b})`;
}

/**
 * Full-screen "who's testing?" picker shown after signing in: one tile per project,
 * plus a tile to start a new one.
 */
export function ProjectPicker({ onOpen, onNew, onImport }: { onOpen: () => void; onNew: () => void; onImport: () => void }) {
  const { data, account, setProjectId } = useStore();

  const stats = useMemo(() => {
    const m = new Map<string, { cases: number; open: number }>();
    for (const p of data.projects) m.set(p.id, { cases: 0, open: 0 });
    for (const t of data.testCases) if (t.status !== 'Deprecated') m.get(t.projectId) && m.get(t.projectId)!.cases++;
    for (const d of data.defects) if (OPEN_DEFECT_STATUSES.includes(d.status)) m.get(d.projectId) && m.get(d.projectId)!.open++;
    return m;
  }, [data]);

  const projects = [...data.projects].sort((a, b) => a.name.localeCompare(b.name));
  const open = (p: Project) => {
    setProjectId(p.id);
    onOpen();
  };

  return (
    <div className="picker-screen">
      <header className="picker-top">
        <div className="picker-brand"><span className="logo">✈</span> TestPilot</div>
        {account?.kind === 'cloud' && (
          <div className="picker-account">
            <span className="muted-light">{account.email}</span>
            <button className="picker-link" onClick={account.signOut}>Sign out</button>
          </div>
        )}
        {account?.kind === 'demo' && (
          <div className="picker-account">
            <span className="muted-light">Demo mode: changes stay in this browser</span>
            <button className="picker-link" onClick={account.exit}>Sign in</button>
          </div>
        )}
      </header>

      <main className="picker-main">
        <h1 className="picker-title">{projects.length ? 'Which project are you testing?' : 'Start your first project'}</h1>
        <ul className="picker-grid" aria-label="Projects">
          {projects.map((p, i) => {
            const s = stats.get(p.id)!;
            const released = isReleased(p);
            return (
              <li key={p.id} style={{ animationDelay: `${Math.min(i, 12) * 45}ms` }}>
                <button className="picker-tile" onClick={() => open(p)} aria-label={`Open ${p.name}`}>
                  <span className="picker-avatar" style={{ background: tileGradient(p.id) }} aria-hidden="true">
                    {initials(p.name)}
                    <span className={`picker-stage${released ? ' released' : ''}`}>{released ? '✓ Released' : envName(p, p.currentEnvId)}</span>
                  </span>
                  <span className="picker-name">{p.name}</span>
                  <span className="picker-meta">
                    {s.cases} test case{s.cases === 1 ? '' : 's'}{s.open ? ` · ${s.open} open bug${s.open === 1 ? '' : 's'}` : ''}
                  </span>
                  {p.qaEngineer && <span className="picker-meta">QA: {p.qaEngineer}</span>}
                </button>
              </li>
            );
          })}
          <li style={{ animationDelay: `${Math.min(projects.length, 12) * 45}ms` }}>
            <button className="picker-tile picker-add" onClick={onNew}>
              <span className="picker-avatar" aria-hidden="true">+</span>
              <span className="picker-name">Add project</span>
              <span className="picker-meta">Start from a blank project</span>
            </button>
          </li>
        </ul>
        <button className="picker-link picker-import" onClick={onImport}>…or create a project from a test case file or AI output</button>
      </main>
      <Credit />
    </div>
  );
}

import { useMemo, useState } from 'react';
import { filterCases, filterDefectsForCases, type CaseFilters } from '../../domain/filters';
import { breakdownBy, summarise } from '../../domain/metrics';
import { projectSlice } from '../../domain/report';
import { PRIORITIES, RUN_STATUSES, SEVERITIES, TEST_TYPES, type RunStatus } from '../../domain/types';
import { addModule, deleteProject, moduleList } from '../../store/operations';
import { ProjectForm, type NavTarget } from '../App';
import { ConfirmDelete, Empty, FilterSelect } from '../components';
import { useStore } from '../store';
import { Pipeline } from '../Pipeline';
import { resultsEnvId, testedEnvironments } from '../../domain/environments';

const BAR: Record<RunStatus, string> = { Passed: 'var(--pass)', Failed: 'var(--fail)', Blocked: 'var(--block)', 'Not Executed': 'var(--none)' };
const SEV_COLOUR: Record<string, string> = { Critical: 'var(--fail)', Major: '#f97316', Minor: 'var(--block)', Trivial: 'var(--none)' };

export function Overview({ navigate, onNewProject }: { navigate: (t: NavTarget) => void; onNewProject: () => void }) {
  const { data, project, projectId, apply, update } = useStore();
  const [filters, setFilters] = useState<CaseFilters>({});
  const [editing, setEditing] = useState(false);
  const [newModule, setNewModule] = useState('');
  const [moduleError, setModuleError] = useState<string>();
  const [viewEnv, setViewEnv] = useState<string>('');
  // Environments the project has reached: results exist only for these.
  const reached = project ? testedEnvironments(project) : [];
  const envId = reached.some((e) => e.id === viewEnv) ? viewEnv : project ? resultsEnvId(project) : undefined;

  const slice = useMemo(() => projectSlice(data, projectId, envId), [data, projectId, envId]);
  const modules = useMemo(() => moduleList(data, projectId), [data, projectId]);
  const filteredCases = useMemo(() => filterCases(slice.cases, slice.executions, filters), [slice, filters]);
  const filteredDefects = useMemo(() => filterDefectsForCases(slice.defects, filteredCases, filters), [slice, filteredCases, filters]);
  const s = useMemo(() => summarise(filteredCases, slice.executions, filteredDefects), [filteredCases, slice, filteredDefects]);
  const byModule = useMemo(() => breakdownBy(slice.cases, slice.executions, (t) => t.module), [slice]);
  const casesPerModule = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of slice.cases) m.set(c.module, (m.get(c.module) ?? 0) + 1);
    return m;
  }, [slice]);

  if (!project) return null;
  const set = (k: keyof CaseFilters) => (v: string) => setFilters((f) => ({ ...f, [k]: v || undefined }));
  const filtered = Object.values(filters).some(Boolean);
  const counts: Record<RunStatus, number> = { Passed: s.passed, Failed: s.failed, Blocked: s.blocked, 'Not Executed': s.notExecuted };
  const maxSeverity = Math.max(1, ...SEVERITIES.map((x) => s.severity[x]));

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{project.name}</h1>
          <p className="description">{project.description || <span className="muted">No description yet.</span>}</p>
          <p className="small">
            QA engineer: {project.qaEngineer
              ? <b>{project.qaEngineer}</b>
              : <button className="link" onClick={() => setEditing(true)}>not set: add the QA engineer</button>}
          </p>
          <p className="muted small">
            {slice.cases.length} test case{slice.cases.length === 1 ? '' : 's'} · {modules.length} module{modules.length === 1 ? '' : 's'} · {slice.executions.length} execution run{slice.executions.length === 1 ? '' : 's'} · {slice.defects.length} defect{slice.defects.length === 1 ? '' : 's'}
          </p>
        </div>
        <div className="actions">
          <button className="btn" onClick={() => setEditing(true)}>Edit project</button>
          <ConfirmDelete what="this project and all its test cases, executions and defects" label="Delete project" onConfirm={() => update((d) => deleteProject(d, projectId), 'Project deleted')} />
        </div>
      </header>

      <Pipeline navigate={(page) => navigate({ page })} />

      {slice.cases.length === 0 ? (
        <Empty title="This project has no test cases yet">
          <p>Add test cases to start tracking execution progress.</p>
          <button className="btn primary" onClick={() => navigate({ page: 'cases' })}>Add test cases</button>{' '}
          <button className="btn ghost" onClick={onNewProject}>Create another project</button>
        </Empty>
      ) : (
        <>
          <section className="filters" aria-label="Dashboard filters">
            {reached.length > 1 && (
              <label className="filter">
                <span>Results from</span>
                <select value={envId} onChange={(e) => setViewEnv(e.target.value)} aria-label="Results from environment">
                  {reached.map((e) => <option key={e.id} value={e.id}>{e.name}{e.id === project!.currentEnvId ? ' (current)' : ''}</option>)}
                </select>
              </label>
            )}
            <FilterSelect label="Module" value={filters.module ?? ''} options={modules} onChange={set('module')} />
            <FilterSelect label="Priority" value={filters.priority ?? ''} options={PRIORITIES} onChange={set('priority')} />
            <FilterSelect label="Test type" value={filters.type ?? ''} options={TEST_TYPES} onChange={set('type')} />
            <FilterSelect label="Execution status" value={filters.runStatus ?? ''} options={RUN_STATUSES} onChange={set('runStatus')} />
            {filtered && <button className="btn ghost small" onClick={() => setFilters({})}>Clear filters</button>}
          </section>

          <section className="stats" aria-label="Execution metrics">
            <Stat label="Total test cases" value={s.total} note={s.deprecated ? `${s.deprecated} deprecated excluded` : undefined} />
            <Stat label="Passed" value={s.passed} tone="pass" />
            <Stat label="Failed" value={s.failed} tone="fail" />
            <Stat label="Blocked" value={s.blocked} tone="block" />
            <Stat label="Not executed" value={s.notExecuted} tone="none" />
            <Stat label="Pass rate" value={`${s.passRate}%`} note="passed ÷ executed" />
            <Stat label="Defects raised" value={s.defects} note={`${s.openDefects} open`} />
          </section>

          <div className="grid-2">
            <section className="panel">
              <h2>Execution progress</h2>
              <div className="progress-head">
                <strong>{s.progress}%</strong> executed <span className="muted">({s.executed} of {s.total})</span>
              </div>
              <div className="stacked" role="img" aria-label={RUN_STATUSES.map((r) => `${r}: ${counts[r]}`).join(', ')}>
                {s.total > 0 && RUN_STATUSES.map((r) => counts[r] > 0 && (
                  <span key={r} style={{ width: `${(counts[r] / s.total) * 100}%`, background: BAR[r] }} title={`${r}: ${counts[r]}`} />
                ))}
              </div>
              <ul className="legend">
                {RUN_STATUSES.map((r) => (
                  <li key={r}><i style={{ background: BAR[r] }} />{r} <b>{counts[r]}</b> <span className="muted">({s.total ? Math.round((counts[r] / s.total) * 1000) / 10 : 0}%)</span></li>
                ))}
              </ul>
              {s.total === 0 && <p className="muted">No test cases match the current filters.</p>}
            </section>

            <section className="panel">
              <h2>Defect severity</h2>
              {s.defects === 0 ? (
                <p className="muted">No defects in scope.</p>
              ) : (
                <ul className="bars">
                  {SEVERITIES.map((sv) => (
                    <li key={sv}>
                      <span className="bar-label">{sv}</span>
                      <span className="bar-track"><span style={{ width: `${(s.severity[sv] / maxSeverity) * 100}%`, background: SEV_COLOUR[sv] }} /></span>
                      <b>{s.severity[sv]}</b>
                    </li>
                  ))}
                </ul>
              )}
              <button className="btn ghost small" onClick={() => navigate({ page: 'defects' })}>View defects →</button>
            </section>
          </div>
        </>
      )}

      <section className="panel">
        <h2>Modules</h2>
        {modules.length === 0 ? (
          <p className="muted">No modules yet. Add one below or when creating a test case.</p>
        ) : (
          <table className="table">
            <thead><tr><th>Module</th><th className="n">Test cases</th><th className="n">Passed</th><th className="n">Failed</th><th className="n">Blocked</th><th className="n">Not executed</th><th className="n">Pass rate</th></tr></thead>
            <tbody>
              {modules.map((m) => {
                const row = byModule.find((r) => r.key === m);
                return (
                  <tr key={m}>
                    <td><button className="link" onClick={() => setFilters({ module: m })}>{m}</button></td>
                    <td className="n">{row?.total ?? 0}{(casesPerModule.get(m) ?? 0) > (row?.total ?? 0) && <span className="muted small"> (+{(casesPerModule.get(m) ?? 0) - (row?.total ?? 0)} deprecated)</span>}</td>
                    <td className="n">{row?.passed ?? 0}</td>
                    <td className="n">{row?.failed ?? 0}</td>
                    <td className="n">{row?.blocked ?? 0}</td>
                    <td className="n">{row?.notExecuted ?? 0}</td>
                    <td className="n">{row && row.total - row.notExecuted > 0 ? `${row.passRate}%` : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <form
          className="inline-form"
          onSubmit={(e) => {
            e.preventDefault();
            const r = apply((d) => addModule(d, projectId, newModule), `Module "${newModule.trim()}" added`);
            if (r.errors) return setModuleError(r.errors.module);
            setNewModule('');
            setModuleError(undefined);
          }}
        >
          <input value={newModule} onChange={(e) => setNewModule(e.target.value)} placeholder="New module name" aria-label="New module name" />
          <button className="btn" type="submit">Add module</button>
          {moduleError && <span className="error" role="alert">{moduleError}</span>}
        </form>
      </section>

      {editing && <ProjectForm editId={projectId} onClose={() => setEditing(false)} />}
    </div>
  );
}

function Stat({ label, value, tone, note }: { label: string; value: number | string; tone?: string; note?: string }) {
  return (
    <div className={`stat${tone ? ` tone-${tone}` : ''}`}>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {note && <div className="stat-note">{note}</div>}
    </div>
  );
}

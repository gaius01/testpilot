import { useEffect, useMemo, useState } from 'react';
import { filterCases, type CaseFilters } from '../../domain/filters';
import { executionHistory, latestExecutions } from '../../domain/metrics';
import { projectSlice } from '../../domain/report';
import { todayIso } from '../../domain/ids';
import { EXECUTION_STATUSES, NOT_EXECUTED, PRIORITIES, RUN_STATUSES, TEST_TYPES, type Defect, type Execution as Run, type TestCase } from '../../domain/types';
import type { ValidationErrors } from '../../domain/validation';
import { closeRetestedDefects, defectDraftFromExecution, defectsAwaitingRetest, deleteExecution, moduleList, saveExecution } from '../../store/operations';
import { envName, isReleased } from '../../domain/environments';
import type { NavTarget } from '../App';
import { Badge, ConfirmDelete, Detail, Empty, EvidenceInput, EvidenceLink, Field, FilterSelect, TextArea, TextInput } from '../components';
import { useStore } from '../store';
import { DefectForm } from './Defects';
import { PastEnvBanner, ReadyBanner, ReleasedBanner } from '../Pipeline';

const TESTER_KEY = 'testpilot:tester';

export function Execution({ navigate, focus }: { navigate: (t: NavTarget) => void; focus: NavTarget | null }) {
  const { data, projectId, project, viewEnvId, viewingPast } = useStore();
  const [filters, setFilters] = useState<CaseFilters>({});
  const [selectedId, setSelectedId] = useState<string | null>(focus?.caseId ?? null);
  useEffect(() => {
    if (focus?.caseId) setSelectedId(focus.caseId);
  }, [focus]);

  const slice = useMemo(() => projectSlice(data, projectId, viewEnvId), [data, projectId, viewEnvId]);
  const modules = useMemo(() => moduleList(data, projectId), [data, projectId]);
  const latest = useMemo(() => latestExecutions(slice.executions), [slice]);
  const executable = useMemo(
    () => slice.cases.filter((c) => c.status !== 'Deprecated').sort((a, b) => a.caseId.localeCompare(b.caseId, undefined, { numeric: true })),
    [slice],
  );
  const rows = useMemo(() => filterCases(executable, slice.executions, filters), [executable, slice, filters]);
  const set = (k: keyof CaseFilters) => (v: string) => setFilters((f) => ({ ...f, [k]: v || undefined }));
  const selected = executable.find((c) => c.id === selectedId);
  const done = executable.filter((c) => latest.has(c.id)).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Test Execution</h1>
          <p className="muted">
            {viewingPast
              ? <>Viewing results from <b className="env-tag">{envName(project, viewEnvId)}</b> (read-only) · {done} of {executable.length} test cases executed there</>
              : project && isReleased(project)
              ? <>Final results from <b className="env-tag">{envName(project, project.environments[project.environments.length - 2].id)}</b> · {done} of {executable.length} test cases executed</>
              : <>Recording results in <b className="env-tag">{envName(project, project?.currentEnvId)}</b> · {done} of {executable.length} test cases executed there</>}
          </p>
        </div>
      </header>
      <ReadyBanner />
      <ReleasedBanner />
      <PastEnvBanner />
      <section className="filters" aria-label="Execution filters">
        <label className="filter search">
          <span>Search</span>
          <input type="search" value={filters.search ?? ''} onChange={(e) => set('search')(e.target.value)} placeholder="ID or scenario" aria-label="Search test cases" />
        </label>
        <FilterSelect label="Module" value={filters.module ?? ''} options={modules} onChange={set('module')} />
        <FilterSelect label="Priority" value={filters.priority ?? ''} options={PRIORITIES} onChange={set('priority')} />
        <FilterSelect label="Test type" value={filters.type ?? ''} options={TEST_TYPES} onChange={set('type')} />
        <FilterSelect label="Execution status" value={filters.runStatus ?? ''} options={RUN_STATUSES} onChange={set('runStatus')} />
      </section>

      {executable.length === 0 ? (
        <Empty title="Nothing to execute">
          Add test cases with status Draft or Ready first. <button className="btn ghost small" onClick={() => navigate({ page: 'cases' })}>Go to test cases</button>
        </Empty>
      ) : (
        <div className="split">
          <ul className="run-list" aria-label="Test cases to execute">
            {rows.length === 0 && <li className="muted pad">No test cases match these filters.</li>}
            {rows.map((c) => (
              <li key={c.id}>
                <button className={c.id === selectedId ? 'selected' : ''} onClick={() => setSelectedId(c.id)} aria-pressed={c.id === selectedId}>
                  <span className="mono">{c.caseId}</span>
                  <Badge value={latest.get(c.id)?.status ?? NOT_EXECUTED} />
                  <span className="run-title">{c.scenario}</span>
                </button>
              </li>
            ))}
          </ul>
          <div className="run-panel">
            {selected ? <RunPanel key={`${selected.id}:${viewEnvId}`} tc={selected} latestStatus={latest.get(selected.id)?.status} navigate={navigate} /> : <Empty title="Select a test case">Choose a test case on the left to record its result.</Empty>}
          </div>
        </div>
      )}
    </div>
  );
}

function blankRun(tc: TestCase, qaEngineer = '', status?: Run['status']): Partial<Run> {
  let tester = '';
  try {
    tester = localStorage.getItem(TESTER_KEY) ?? '';
  } catch {
    /* ignore */
  }
  tester ||= qaEngineer;
  return { testCaseId: tc.id, projectId: tc.projectId, status, actualResult: '', notes: '', tester, executedOn: todayIso() };
}

function RunPanel({ tc, latestStatus, navigate }: { tc: TestCase; latestStatus?: Run['status']; navigate: (t: NavTarget) => void }) {
  const { data, apply, update, viewingPast, viewEnvId } = useStore();
  const history = executionHistory(tc.id, data.executions);
  const project = data.projects.find((p) => p.id === tc.projectId);
  const [run, setRun] = useState<Partial<Run>>(() => blankRun(tc, project?.qaEngineer, latestStatus));
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [defectDraft, setDefectDraft] = useState<Partial<Defect> | null>(null);
  const [lastFailedId, setLastFailedId] = useState<string | null>(null);
  const [justPassed, setJustPassed] = useState(false);
  const awaitingRetest = defectsAwaitingRetest(data, tc.id);
  const editing = Boolean(run.id);
  const linkedDefects = data.defects.filter((d) => d.testCaseId === tc.id && d.environmentId === project?.currentEnvId);

  // Keep the selected status in sync when the latest run in this environment changes
  // (e.g. after recording, editing, or deleting a run), without clobbering an active edit.
  useEffect(() => {
    if (!editing) setRun((r) => (r.status === latestStatus ? r : { ...r, status: latestStatus }));
  }, [latestStatus, editing]);

  const set = <K extends keyof Run>(k: K) => (v: Run[K]) => {
    setRun((r) => ({ ...r, [k]: v }));
    setErrors((e) => {
      if (!e[k] && !(k === 'status' && (e.actualResult || e.notes))) return e;
      const next = { ...e };
      delete next[k];
      if (k === 'status') {
        delete next.actualResult;
        delete next.notes;
      }
      return next;
    });
  };

  const submit = () => {
    const r = apply((d) => saveExecution(d, run), editing ? 'Execution result updated' : `${tc.caseId} recorded as ${run.status}`);
    if (r.errors) return setErrors(r.errors);
    try {
      if (run.tester) localStorage.setItem(TESTER_KEY, run.tester);
    } catch {
      /* ignore */
    }
    setErrors({});
    setLastFailedId(run.status === 'Failed' ? r.id! : null);
    setJustPassed(run.status === 'Passed' && !editing);
    setRun(blankRun(tc, project?.qaEngineer, run.status));
  };

  const failedRun = lastFailedId ? data.executions.find((e) => e.id === lastFailedId) : undefined;
  const failedRunHasDefect = failedRun && data.defects.some((d) => d.executionId === failedRun.id);

  return (
    <div>
      <div className="run-head">
        <h2><span className="mono">{tc.caseId}</span> {tc.scenario} <Badge value={latestStatus ?? NOT_EXECUTED} /></h2>
        <button className="btn ghost small" onClick={() => navigate({ page: 'cases', caseId: tc.id })}>Open test case</button>
      </div>
      <dl className="details">
        <Detail label="Module" value={tc.module} />
        <Detail label="Feature" value={tc.feature} />
        <Detail label="Priority" value={<Badge value={tc.priority} />} />
        <Detail label="Type" value={tc.type} />
      </dl>
      <dl className="details stacked-details">
        <Detail label="Preconditions" value={<pre>{tc.preconditions}</pre>} />
        <Detail label="Test Steps" value={<pre>{tc.steps}</pre>} />
        <Detail label="Test Data" value={<pre>{tc.testData}</pre>} />
        <Detail label="Expected Result" value={<pre>{tc.expectedResult}</pre>} />
      </dl>

      {failedRun && !failedRunHasDefect && (
        <div className="callout fail" role="status">
          <span><b>{tc.caseId} failed.</b> Raise a defect linked to this test case and execution?</span>
          <button className="btn danger" onClick={() => setDefectDraft(defectDraftFromExecution(tc, failedRun))}>Raise defect</button>
        </div>
      )}

      {justPassed && awaitingRetest.length > 0 && (
        <div className="callout pass" role="status">
          <span><b>Retest passed.</b> Close {awaitingRetest.map((d) => `${d.bugId} (${d.status})`).join(', ')}?</span>
          <button className="btn primary" onClick={() => { apply((d) => closeRetestedDefects(d, tc.id), `${awaitingRetest.map((d) => d.bugId).join(', ')} closed`); setJustPassed(false); }}>
            Close defect{awaitingRetest.length > 1 ? 's' : ''}
          </button>
        </div>
      )}

      {viewingPast && !editing ? (
        <p className="callout past">Looking back at {envName(project, viewEnvId)}: results are read-only here. Switch back to the current environment to record a run.</p>
      ) : project && isReleased(project) && !editing ? (
        <p className="callout pass">Released to {envName(project, project.currentEnvId)}: no new results are recorded. Past runs below can still be corrected.</p>
      ) : (
      <form className="panel run-form" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        <h3>{editing ? `Edit execution of ${run.executedOn}` : 'Record result'}</h3>
        <fieldset className={`status-pick${errors.status ? ' has-error' : ''}`}>
          <legend>Execution status <span className="req">*</span></legend>
          {EXECUTION_STATUSES.map((s) => (
            <label key={s} className={`status-opt s-${s.toLowerCase()}${run.status === s ? ' on' : ''}`}>
              <input type="radio" name="status" value={s} checked={run.status === s} onChange={() => set('status')(s)} />
              {s}
            </label>
          ))}
          {errors.status && <div className="error" role="alert">{errors.status}</div>}
        </fieldset>
        <div className="form-grid">
          <TextArea label="Actual Result" value={run.actualResult ?? ''} onChange={set('actualResult')} error={errors.actualResult} required={run.status !== 'Passed'} rows={3} placeholder="What actually happened" />
          <TextArea label="Tester notes" value={run.notes ?? ''} onChange={set('notes')} error={errors.notes} required={run.status === 'Blocked'} rows={2} placeholder={run.status === 'Blocked' ? 'What is blocking this test?' : 'Build, browser, observations…'} />
          <Field label="Execution date" required error={errors.executedOn}>
            {(id) => <input id={id} type="date" max={todayIso()} value={run.executedOn ?? ''} aria-invalid={!!errors.executedOn} onChange={(e) => set('executedOn')(e.target.value)} />}
          </Field>
          <TextInput label="Tester" value={run.tester ?? ''} onChange={set('tester')} />
          <EvidenceInput value={run.evidence} onChange={(a) => set('evidence')(a)} error={errors.evidence} />
        </div>
        <div className="form-actions">
          {editing && <button type="button" className="btn ghost" onClick={() => { setRun(blankRun(tc, project?.qaEngineer, latestStatus)); setErrors({}); }}>Cancel edit</button>}
          <button type="submit" className="btn primary">{editing ? 'Update result' : 'Save result'}</button>
        </div>
      </form>
      )}

      <h3>Execution history ({history.length})</h3>
      {history.length === 0 ? <p className="muted">No runs recorded yet.</p> : (
        <table className="table compact">
          <thead><tr><th>Date</th><th>Environment</th><th>Status</th><th>Actual result / notes</th><th>Tester</th><th>Evidence</th><th /></tr></thead>
          <tbody>
            {history.map((e, i) => {
              const defects = data.defects.filter((d) => d.executionId === e.id);
              return (
                <tr key={e.id} className={i === 0 ? 'current' : ''}>
                  <td>{e.executedOn}{i === 0 && <div className="muted small">latest</div>}</td>
                  <td>{envName(project, e.environmentId)}</td>
                  <td><Badge value={e.status} /></td>
                  <td className="wrap">{e.actualResult}{e.notes && <div className="muted small">{e.notes}</div>}
                    {defects.map((d) => <div key={d.id}><button className="link small" onClick={() => navigate({ page: 'defects', defectId: d.id })}>{d.bugId}</button></div>)}
                  </td>
                  <td>{e.tester}</td>
                  <td>{e.evidence ? <EvidenceLink a={e.evidence} /> : ''}</td>
                  <td className="row-actions">
                    <button className="btn ghost small" onClick={() => { setRun(e); setErrors({}); }}>Edit</button>
                    {e.status === 'Failed' && !defects.length && e.id !== failedRun?.id && <button className="btn ghost small" onClick={() => setDefectDraft(defectDraftFromExecution(tc, e))}>Raise defect</button>}
                    <ConfirmDelete what="this run" onConfirm={() => update((d) => deleteExecution(d, e.id), 'Execution deleted')} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      {linkedDefects.length > 0 && (
        <p className="muted small">Linked defects: {linkedDefects.map((d) => `${d.bugId} (${d.status})`).join(', ')}</p>
      )}
      {defectDraft && <DefectForm initial={defectDraft} onClose={() => setDefectDraft(null)} onSaved={() => { setDefectDraft(null); setLastFailedId(null); }} />}
    </div>
  );
}

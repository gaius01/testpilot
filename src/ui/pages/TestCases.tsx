import { useEffect, useMemo, useState } from 'react';
import { filterCases, type CaseFilters } from '../../domain/filters';
import { executionHistory, latestExecutions } from '../../domain/metrics';
import { projectSlice } from '../../domain/report';
import { suggestCaseId, todayIso } from '../../domain/ids';
import { CSV_MIME, buildTestCasesCsv, safeFileName } from '../../services/csvExport';
import { CASE_STATUSES, PRIORITIES, RUN_STATUSES, TEST_TYPES, NOT_EXECUTED, type TestCase } from '../../domain/types';
import type { ValidationErrors } from '../../domain/validation';
import { deleteTestCase, moduleList, saveTestCase } from '../../store/operations';
import type { NavTarget } from '../App';
import { Badge, ConfirmDelete, Detail, Empty, Field, FilterSelect, Modal, Select, TextArea, TextInput, downloadBlob } from '../components';
import { useStore } from '../store';
import { ImportCases } from '../ImportCases';
import { PastEnvBanner, ReleasedBanner } from '../Pipeline';
import { RecordHistory } from './Activity';
import { envName, fixedAndRetested } from '../../domain/environments';
import { OPEN_DEFECT_STATUSES } from '../../domain/types';

const byCaseId = (a: TestCase, b: TestCase) => a.caseId.localeCompare(b.caseId, undefined, { numeric: true });

export function TestCases({ navigate, focus }: { navigate: (t: NavTarget) => void; focus: NavTarget | null }) {
  const { data, projectId, project, viewEnvId, notify } = useStore();
  const [filters, setFilters] = useState<CaseFilters>({});
  const [showDeprecated, setShowDeprecated] = useState(false);
  const [editing, setEditing] = useState<Partial<TestCase> | null>(null);
  const [viewId, setViewId] = useState<string | null>(focus?.caseId ?? null);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    if (focus?.caseId) setViewId(focus.caseId);
  }, [focus]);

  const slice = useMemo(() => projectSlice(data, projectId, viewEnvId), [data, projectId, viewEnvId]);
  const modules = useMemo(() => moduleList(data, projectId), [data, projectId]);
  const latest = useMemo(() => latestExecutions(slice.executions), [slice]);
  const rows = useMemo(
    () => filterCases(slice.cases, slice.executions, filters).filter((c) => showDeprecated || c.status !== 'Deprecated').sort(byCaseId),
    [slice, filters, showDeprecated],
  );
  const set = (k: keyof CaseFilters) => (v: string) => setFilters((f) => ({ ...f, [k]: v || undefined }));
  const viewing = slice.cases.find((c) => c.id === viewId);

  const exportCsv = () => {
    const csv = buildTestCasesCsv(data, projectId);
    const name = `${safeFileName(project?.name ?? 'project')}_test-cases_${todayIso()}.csv`;
    downloadBlob(csv, name, CSV_MIME);
    notify(`Exported ${name}`);
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Test Cases</h1>
          <p className="muted">{slice.cases.length} test case{slice.cases.length === 1 ? '' : 's'} in this project</p>
        </div>
        <div className="actions">
          {slice.cases.length > 0 && <button className="btn" onClick={exportCsv} title="Export all test cases in this project to CSV">Export CSV</button>}
          <button className="btn" onClick={() => setImporting(true)}>Import from file / AI</button>
          <button className="btn primary" onClick={() => setEditing({ projectId, priority: 'Medium', type: 'Functional', status: 'Ready', module: filters.module ?? '' })}>
            + New test case
          </button>
        </div>
      </header>

      <ReleasedBanner />
      <PastEnvBanner />
      <section className="filters" aria-label="Test case filters">
        <label className="filter search">
          <span>Search</span>
          <input type="search" placeholder="ID, scenario, feature…" value={filters.search ?? ''} onChange={(e) => set('search')(e.target.value)} aria-label="Search test cases" />
        </label>
        <FilterSelect label="Module" value={filters.module ?? ''} options={modules} onChange={set('module')} />
        <FilterSelect label="Priority" value={filters.priority ?? ''} options={PRIORITIES} onChange={set('priority')} />
        <FilterSelect label="Test type" value={filters.type ?? ''} options={TEST_TYPES} onChange={set('type')} />
        <FilterSelect label="Execution status" value={filters.runStatus ?? ''} options={RUN_STATUSES} onChange={set('runStatus')} />
        <label className="check"><input type="checkbox" checked={showDeprecated} onChange={(e) => setShowDeprecated(e.target.checked)} /> Show deprecated</label>
      </section>

      {slice.cases.length === 0 ? (
        <Empty title="No test cases yet">Create the first test case with “New test case”, or <button className="link" onClick={() => setImporting(true)}>import them from a file or an AI tool</button>.</Empty>
      ) : rows.length === 0 ? (
        <Empty title="No test cases match these filters"><button className="btn ghost small" onClick={() => setFilters({})}>Clear filters</button></Empty>
      ) : (
        <div className="table-wrap">
          <table className="table clickable">
            <thead>
              <tr><th>ID</th><th>Module</th><th>Feature</th><th>Scenario</th><th>Priority</th><th>Type</th><th>Status</th><th>Last result{project ? ` (${envName(project, viewEnvId)})` : ''}</th></tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} onClick={() => setViewId(c.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setViewId(c.id)}>
                  <td className="mono">{c.caseId}</td>
                  <td>{c.module}</td>
                  <td>{c.feature}</td>
                  <td className="wrap">{c.scenario}</td>
                  <td><Badge value={c.priority} /></td>
                  <td>{c.type}</td>
                  <td>{c.status}</td>
                  <td><Badge value={latest.get(c.id)?.status ?? NOT_EXECUTED} /><BugTag caseId={c.id} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Showing {rows.length} of {slice.cases.length}</p>
        </div>
      )}

      {viewing && (
        <CaseDetail
          tc={viewing}
          onClose={() => setViewId(null)}
          onEdit={() => { setEditing(viewing); setViewId(null); }}
          onDuplicate={() => {
            const { id: _id, createdAt: _c, updatedAt: _u, ...rest } = viewing;
            setEditing({ ...rest, caseId: suggestCaseId(viewing.module, slice.cases.map((c) => c.caseId)) });
            setViewId(null);
          }}
          navigate={navigate}
        />
      )}
      {importing && <ImportCases onClose={() => setImporting(false)} />}
      {editing && <CaseForm initial={editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); setViewId(id); }} />}
    </div>
  );
}

/** Shows whether a case has an open bug, or had one that was fixed and retested. */
function BugTag({ caseId }: { caseId: string }) {
  const { data, viewEnvId } = useStore();
  // Only bugs found in the environment being viewed: each environment has its own.
  const defects = data.defects.filter((d) => d.testCaseId === caseId && d.environmentId === viewEnvId);
  if (!defects.length) return null;
  const open = defects.filter((d) => OPEN_DEFECT_STATUSES.includes(d.status));
  if (open.length) return <div><span className="tag bad" title={open.map((d) => d.bugId).join(', ')}>Open bug{open.length > 1 ? 's' : ''}: {open.map((d) => d.bugId).join(', ')}</span></div>;
  const fixed = defects.filter((d) => fixedAndRetested(d, data));
  if (fixed.length) return <div><span className="tag ok" title="This case failed, the bug was fixed and the retest passed">✓ Bug fixed: {fixed.map((d) => d.bugId).join(', ')}</span></div>;
  return null;
}

function CaseDetail({ tc, onClose, onEdit, onDuplicate, navigate }: { tc: TestCase; onClose: () => void; onEdit: () => void; onDuplicate: () => void; navigate: (t: NavTarget) => void }) {
  const { data, update, project } = useStore();
  const history = executionHistory(tc.id, data.executions);
  const defects = data.defects.filter((d) => d.testCaseId === tc.id);
  return (
    <Modal
      title={`${tc.caseId} – ${tc.scenario}`}
      onClose={onClose}
      size="lg"
      footer={
        <>
          <ConfirmDelete what={`${tc.caseId} and its ${history.length} execution record(s)`} onConfirm={() => { update((d) => deleteTestCase(d, tc.id), `${tc.caseId} deleted`); onClose(); }} />
          <span className="spacer" />
          <button className="btn" onClick={onDuplicate}>Duplicate</button>
          <button className="btn" onClick={onEdit}>Edit</button>
          {tc.status !== 'Deprecated' && <button className="btn primary" onClick={() => navigate({ page: 'execution', caseId: tc.id })}>Execute ▶</button>}
        </>
      }
    >
      <dl className="details">
        <Detail label="Test Case ID" value={<span className="mono">{tc.caseId}</span>} />
        <Detail label="Module" value={tc.module} />
        <Detail label="Feature" value={tc.feature} />
        <Detail label="Priority" value={<Badge value={tc.priority} />} />
        <Detail label="Test Type" value={tc.type} />
        <Detail label="Status" value={tc.status} />
        <Detail label="PRD" value={data.prds.find((p) => p.id === tc.prdId)?.title} />
      </dl>
      <dl className="details stacked-details">
        <Detail label="Test Scenario" value={tc.scenario} />
        <Detail label="Preconditions" value={<pre>{tc.preconditions}</pre>} />
        <Detail label="Test Steps" value={<pre>{tc.steps}</pre>} />
        <Detail label="Test Data" value={<pre>{tc.testData}</pre>} />
        <Detail label="Expected Result" value={<pre>{tc.expectedResult}</pre>} />
      </dl>
      <h3>Execution history ({history.length})</h3>
      {history.length === 0 ? <p className="muted">Not executed yet.</p> : (
        <table className="table compact">
          <thead><tr><th>Date</th><th>Environment</th><th>Status</th><th>Actual result</th><th>Tester</th></tr></thead>
          <tbody>{history.map((e) => <tr key={e.id}><td>{e.executedOn}</td><td>{envName(project, e.environmentId)}</td><td><Badge value={e.status} /></td><td className="wrap">{e.actualResult}</td><td>{e.tester}</td></tr>)}</tbody>
        </table>
      )}
      <h3>Linked defects ({defects.length})</h3>
      {defects.length === 0 ? <p className="muted">None.</p> : (
        <ul className="plain">{defects.map((d) => <li key={d.id}><button className="link" onClick={() => navigate({ page: 'defects', defectId: d.id })}>{d.bugId}</button> {d.title} <Badge value={d.status} /> <span className="muted small">found in {envName(project, d.environmentId)}</span></li>)}</ul>
      )}
      <RecordHistory recordId={tc.id} />
    </Modal>
  );
}

export function CaseForm({ initial, onClose, onSaved }: { initial: Partial<TestCase>; onClose: () => void; onSaved: (id: string) => void }) {
  const { data, projectId, apply } = useStore();
  const modules = moduleList(data, projectId);
  const existingIds = data.testCases.filter((t) => t.projectId === projectId).map((t) => t.caseId);
  const prds = data.prds.filter((p) => p.projectId === projectId);
  const [tc, setTc] = useState<Partial<TestCase>>(() => ({
    caseId: initial.caseId ?? (initial.module ? suggestCaseId(initial.module, existingIds) : ''),
    preconditions: '', testData: '', feature: '', scenario: '', steps: '', expectedResult: '',
    ...initial,
  }));
  const [errors, setErrors] = useState<ValidationErrors>({});
  const isEdit = Boolean(initial.id);
  const set = <K extends keyof TestCase>(k: K) => (v: TestCase[K]) => setTc((t) => ({ ...t, [k]: v }));

  const submit = () => {
    const r = apply((d) => saveTestCase(d, tc), isEdit ? `${tc.caseId} updated` : `${tc.caseId?.trim()} created`);
    if (r.errors) return setErrors(r.errors);
    onSaved(r.id!);
  };

  return (
    <Modal
      title={isEdit ? `Edit ${initial.caseId}` : 'New test case'}
      onClose={onClose}
      size="lg"
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}>{isEdit ? 'Save changes' : 'Create test case'}</button></>}
    >
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        {Object.keys(errors).length > 0 && <div className="form-error wide" role="alert">Please fix the highlighted fields.</div>}
        <Field label="Module" required error={errors.module}>
          {(id) => (
            <>
              <input
                id={id}
                list="module-options"
                value={tc.module ?? ''}
                aria-invalid={!!errors.module}
                onChange={(e) => set('module')(e.target.value)}
                onBlur={() => {
                  if (!isEdit && tc.module && !tc.caseId?.trim()) set('caseId')(suggestCaseId(tc.module, existingIds));
                }}
              />
              <datalist id="module-options">{modules.map((m) => <option key={m} value={m} />)}</datalist>
            </>
          )}
        </Field>
        <Field label="Test Case ID" required error={errors.caseId} hint="Must be unique within the project">
          {(id) => (
            <div className="with-button">
              <input id={id} className="mono" value={tc.caseId ?? ''} aria-invalid={!!errors.caseId} onChange={(e) => set('caseId')(e.target.value)} />
              {!isEdit && <button type="button" className="btn ghost small" disabled={!tc.module?.trim()} onClick={() => set('caseId')(suggestCaseId(tc.module!, existingIds))}>Suggest</button>}
            </div>
          )}
        </Field>
        <TextInput label="Feature" value={tc.feature ?? ''} onChange={set('feature')} error={errors.feature} required />
        <Select label="Priority" value={tc.priority ?? ''} options={PRIORITIES} onChange={set('priority')} error={errors.priority} required />
        <Select label="Test Type" value={tc.type ?? ''} options={TEST_TYPES} onChange={set('type')} error={errors.type} required />
        <Select label="Status" value={tc.status ?? ''} options={CASE_STATUSES} onChange={set('status')} error={errors.status} required />
        {prds.length > 0 && (
          <Field label="PRD" error={errors.prdId} hint="The requirements this case tests">
            {(id) => (
              <select id={id} value={tc.prdId ?? ''} onChange={(e) => set('prdId')(e.target.value)}>
                <option value="">None</option>
                {prds.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
              </select>
            )}
          </Field>
        )}
        <TextInput label="Test Scenario" value={tc.scenario ?? ''} onChange={set('scenario')} error={errors.scenario} required wide />
        <TextArea label="Preconditions" value={tc.preconditions ?? ''} onChange={set('preconditions')} rows={2} />
        <TextArea label="Test Steps" value={tc.steps ?? ''} onChange={set('steps')} error={errors.steps} required rows={5} placeholder={'1. …\n2. …'} />
        <TextArea label="Test Data" value={tc.testData ?? ''} onChange={set('testData')} rows={2} />
        <TextArea label="Expected Result" value={tc.expectedResult ?? ''} onChange={set('expectedResult')} error={errors.expectedResult} required rows={3} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

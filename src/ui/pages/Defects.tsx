import { useEffect, useMemo, useState } from 'react';
import { suggestBugId } from '../../domain/ids';
import { latestExecutions } from '../../domain/metrics';
import { projectSlice } from '../../domain/report';
import { DEFECT_STATUSES, OPEN_DEFECT_STATUSES, PRIORITIES, SEVERITIES, type Defect } from '../../domain/types';
import type { ValidationErrors } from '../../domain/validation';
import { deleteDefect, moduleList, saveDefect } from '../../store/operations';
import type { NavTarget } from '../App';
import { Badge, ConfirmDelete, Detail, Empty, EvidenceInput, EvidenceLink, Field, FilterSelect, Modal, Select, TextArea, TextInput } from '../components';
import { useStore } from '../store';
import { envName, fixedAndRetested, isReleased, resultsEnvId } from '../../domain/environments';
import { RetestDialog } from '../Retest';
import { DefectRemarks } from '../Remarks';
import { RecordHistory } from './Activity';
import { safeLink } from '../../domain/validation';
import { ticketLabel } from '../../domain/tickets';
import { ReadyBanner, ReleasedBanner } from '../Pipeline';
import { BugReport } from '../BugReport';

const SEVERITY_ORDER = Object.fromEntries(SEVERITIES.map((s, i) => [s, i]));

/** env: undefined = the environment being viewed, '*' = all environments, or an environment id. */
interface DefectFilters { env?: string; module?: string; severity?: string; status?: string; priority?: string; search?: string; openOnly?: boolean }

export function Defects({ navigate, focus }: { navigate: (t: NavTarget) => void; focus: NavTarget | null }) {
  const { data, projectId, project, viewEnvId } = useStore();
  const [f, setF] = useState<DefectFilters>({});
  const envFilter = f.env ?? viewEnvId;
  const [editing, setEditing] = useState<Partial<Defect> | null>(null);
  const [viewId, setViewId] = useState<string | null>(focus?.defectId ?? null);
  const [reportIds, setReportIds] = useState<string[] | null>(null);
  const [retesting, setRetesting] = useState<Defect | null>(null);
  useEffect(() => {
    if (focus?.defectId) setViewId(focus.defectId);
  }, [focus]);

  // Defects from every environment: an open one anywhere blocks the next move.
  const slice = useMemo(() => projectSlice(data, projectId, 'all'), [data, projectId]);
  const modules = useMemo(() => moduleList(data, projectId), [data, projectId]);
  const caseIdOf = (id?: string) => slice.cases.find((c) => c.id === id)?.caseId;
  const rows = useMemo(() => {
    const q = f.search?.trim().toLowerCase();
    return slice.defects
      .filter((d) =>
        (envFilter === '*' || d.environmentId === envFilter) &&
        (!f.module || d.module === f.module) &&
        (!f.severity || d.severity === f.severity) &&
        (!f.status || d.status === f.status) &&
        (!f.priority || d.priority === f.priority) &&
        (!f.openOnly || OPEN_DEFECT_STATUSES.includes(d.status)) &&
        (!q || `${d.bugId} ${d.title} ${d.description}`.toLowerCase().includes(q)))
      .sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity] || a.bugId.localeCompare(b.bugId, undefined, { numeric: true }));
  }, [slice, f, envFilter]);
  const set = (k: keyof DefectFilters) => (v: string) => setF((x) => ({ ...x, [k]: v || undefined }));
  const viewing = slice.defects.find((d) => d.id === viewId);
  const inEnv = slice.defects.filter((d) => envFilter === '*' || d.environmentId === envFilter);
  const open = inEnv.filter((d) => OPEN_DEFECT_STATUSES.includes(d.status)).length;

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Defects</h1>
          <p className="muted">{inEnv.length} defect{inEnv.length === 1 ? '' : 's'} {envFilter === '*' ? 'across all environments' : <>found in <b className="env-tag">{envName(project, envFilter)}</b></>} · {open} open</p>
        </div>
        <div className="actions">
          {rows.length > 0 && <button className="btn" onClick={() => setReportIds(rows.map((d) => d.id))} title="One styled report per defect shown below, ready to save as PDF">Bug reports ({rows.length})</button>}
          <button className="btn primary" onClick={() => setEditing({ projectId, severity: 'Major', priority: 'Medium', status: 'New' })}>+ New defect</button>
        </div>
      </header>
      <ReadyBanner />
      <ReleasedBanner />
      <section className="filters" aria-label="Defect filters">
        <label className="filter search">
          <span>Search</span>
          <input type="search" value={f.search ?? ''} onChange={(e) => set('search')(e.target.value)} placeholder="Bug ID or title" aria-label="Search defects" />
        </label>
        {project && project.environments.length > 1 && (
          <label className="filter">
            <span>Found in</span>
            <select value={envFilter} onChange={(e) => setF((x) => ({ ...x, env: e.target.value }))} aria-label="Found in">
              <option value="*">All environments</option>
              {project.environments.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          </label>
        )}
        <FilterSelect label="Module" value={f.module ?? ''} options={modules} onChange={set('module')} />
        <FilterSelect label="Severity" value={f.severity ?? ''} options={SEVERITIES} onChange={set('severity')} />
        <FilterSelect label="Priority" value={f.priority ?? ''} options={PRIORITIES} onChange={set('priority')} />
        <FilterSelect label="Status" value={f.status ?? ''} options={DEFECT_STATUSES} onChange={set('status')} />
        <label className="check"><input type="checkbox" checked={!!f.openOnly} onChange={(e) => setF((x) => ({ ...x, openOnly: e.target.checked }))} /> Open only</label>
      </section>

      {slice.defects.length === 0 ? (
        <Empty title="No defects raised">Defects are usually raised from a failed execution on the Test Execution page, or with “New defect”.</Empty>
      ) : rows.length === 0 ? (
        <Empty title="No defects match these filters"><button className="btn ghost small" onClick={() => setF({})}>Clear filters</button></Empty>
      ) : (
        <div className="table-wrap">
          <table className="table clickable">
            <thead><tr><th>Bug ID</th><th>Title</th><th>Found in</th><th>Module</th><th>Severity</th><th>Priority</th><th>Status</th><th>Test case</th><th>Raised</th></tr></thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} onClick={() => setViewId(d.id)} tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setViewId(d.id)}>
                  <td className="mono">{d.bugId}{safeLink(d.ticketUrl) && <div><a className="small" href={safeLink(d.ticketUrl)} target="_blank" rel="noopener noreferrer" onClick={(e) => e.stopPropagation()} title={d.ticketUrl}>{ticketLabel(d.ticketUrl)} ↗</a></div>}</td>
                  <td className="wrap">{d.title}{fixedAndRetested(d, data) && <> <span className="tag ok">✓ Fixed &amp; retested</span></>}</td>
                  <td>{envName(project, d.environmentId)}</td>
                  <td>{d.module}</td>
                  <td><Badge value={d.severity} /></td>
                  <td><Badge value={d.priority} /></td>
                  <td><Badge value={d.status} /></td>
                  <td className="mono">{caseIdOf(d.testCaseId) ?? <span className="muted">—</span>}</td>
                  <td>{d.createdAt.slice(0, 10)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {viewing && (
        <Modal
          title={`${viewing.bugId} – ${viewing.title}`}
          onClose={() => setViewId(null)}
          size="lg"
          footer={
            <>
              <DeleteDefect d={viewing} onDone={() => setViewId(null)} />
              <span className="spacer" />
              <button className="btn" onClick={() => setReportIds([viewing.id])}>Bug report / PDF</button>
              {OPEN_DEFECT_STATUSES.includes(viewing.status) && !(project && isReleased(project)) && <button className="btn" onClick={() => { setRetesting(viewing); setViewId(null); }}>Retest</button>}
              <button className="btn primary" onClick={() => { setEditing(viewing); setViewId(null); }}>Edit</button>
            </>
          }
        >
          <dl className="details">
            <Detail label="Bug ID" value={<span className="mono">{viewing.bugId}</span>} />
            <Detail label="Module" value={viewing.module} />
            <Detail label="Found in" value={envName(project, viewing.environmentId)} />
            <Detail label="Ticket" value={safeLink(viewing.ticketUrl) ? <a href={safeLink(viewing.ticketUrl)} target="_blank" rel="noopener noreferrer" title={viewing.ticketUrl}>{ticketLabel(viewing.ticketUrl)} ↗</a> : undefined} />
            <Detail label="Severity" value={<Badge value={viewing.severity} />} />
            <Detail label="Priority" value={<Badge value={viewing.priority} />} />
            <Detail label="Status" value={<><Badge value={viewing.status} />{fixedAndRetested(viewing, data) && <> <span className="tag ok">✓ Fixed &amp; retested</span></>}</>} />
            <Detail label="Linked test case" value={viewing.testCaseId ? <button className="link mono" onClick={() => navigate({ page: 'cases', caseId: viewing.testCaseId })}>{caseIdOf(viewing.testCaseId)}</button> : undefined} />
          </dl>
          <dl className="details stacked-details">
            <Detail label="Description" value={<pre>{viewing.description}</pre>} />
            <Detail label="Environment details" value={viewing.environment} />
            <Detail label="Preconditions" value={<pre>{viewing.preconditions}</pre>} />
            <Detail label="Steps to reproduce" value={<pre>{viewing.stepsToReproduce}</pre>} />
            <Detail label="Expected result" value={<pre>{viewing.expectedResult}</pre>} />
            <Detail label="Actual result" value={<pre>{viewing.actualResult}</pre>} />
            <Detail label="Evidence" value={viewing.evidence ? <EvidenceLink a={viewing.evidence} /> : undefined} />
            <Detail label="Raised / updated" value={`${viewing.createdAt.slice(0, 10)} / ${viewing.updatedAt.slice(0, 10)}`} />
          </dl>
          <DefectRemarks defect={viewing} />
          <RecordHistory recordId={viewing.id} />
        </Modal>
      )}
      {retesting && <RetestDialog defect={retesting} onClose={() => { setViewId(retesting.id); setRetesting(null); }} />}
      {reportIds && (
        <BugReport
          defectIds={reportIds}
          onClose={() => setReportIds(null)}
          onEdit={(d) => { setReportIds(null); setViewId(null); setEditing(d); }}
        />
      )}
      {editing && <DefectForm initial={editing} onClose={() => setEditing(null)} onSaved={(id) => { setEditing(null); setViewId(id); }} />}
    </div>
  );
}

function DeleteDefect({ d, onDone }: { d: Defect; onDone: () => void }) {
  const { update } = useStore();
  return <ConfirmDelete what={d.bugId} onConfirm={() => { update((x) => deleteDefect(x, d.id), `${d.bugId} deleted`); onDone(); }} />;
}

export function DefectForm({ initial, onClose, onSaved }: { initial: Partial<Defect>; onClose: () => void; onSaved: (id: string) => void }) {
  const { data, projectId, project, apply } = useStore();
  const slice = projectSlice(data, projectId, 'all');
  const modules = moduleList(data, projectId);
  const latest = latestExecutions(slice.executions);
  const isEdit = Boolean(initial.id);
  const [d, setD] = useState<Partial<Defect>>(() => ({
    bugId: initial.bugId ?? suggestBugId(slice.defects.map((x) => x.bugId)),
    title: '', description: '', module: '', preconditions: '', stepsToReproduce: '', expectedResult: '', actualResult: '',
    environment: '',
    environmentId: project ? resultsEnvId(project) : undefined,
    ...initial,
    projectId,
  }));
  const [errors, setErrors] = useState<ValidationErrors>({});
  const set = <K extends keyof Defect>(k: K) => (v: Defect[K]) => setD((x) => ({ ...x, [k]: v }));
  const linkedExec = d.executionId ? slice.executions.find((e) => e.id === d.executionId) : undefined;
  // Failed cases first so the most likely link is easy to find.
  const caseOptions = [...slice.cases].sort((a, b) =>
    Number(latest.get(b.id)?.status === 'Failed') - Number(latest.get(a.id)?.status === 'Failed') || a.caseId.localeCompare(b.caseId, undefined, { numeric: true }));

  const submit = () => {
    const r = apply((x) => saveDefect(x, d), isEdit ? `${d.bugId} updated` : `${d.bugId?.trim()} raised`);
    if (r.errors) return setErrors(r.errors);
    onSaved(r.id!);
  };

  return (
    <Modal
      title={isEdit ? `Edit ${initial.bugId}` : 'Raise defect'}
      onClose={onClose}
      size="lg"
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}>{isEdit ? 'Save changes' : 'Raise defect'}</button></>}
    >
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        {Object.keys(errors).length > 0 && <div className="form-error wide" role="alert">Please fix the highlighted fields.</div>}
        <TextInput label="Bug ID" value={d.bugId ?? ''} onChange={set('bugId')} error={errors.bugId} required />
        <Field label="Linked test case" error={errors.testCaseId ?? errors.executionId}>
          {(id) => (
            <select
              id={id}
              value={d.testCaseId ?? ''}
              onChange={(e) => {
                const tc = slice.cases.find((c) => c.id === e.target.value);
                // Changing the case breaks the link to the original execution.
                setD((x) => ({ ...x, testCaseId: e.target.value || undefined, executionId: e.target.value === initial.testCaseId ? initial.executionId : undefined, module: x.module || tc?.module || '' }));
              }}
            >
              <option value="">— Not linked —</option>
              {caseOptions.map((c) => <option key={c.id} value={c.id}>{c.caseId} · {c.scenario.slice(0, 50)}{latest.get(c.id)?.status === 'Failed' ? ' (Failed)' : ''}</option>)}
            </select>
          )}
        </Field>
        {linkedExec && <div className="hint wide">Raised from the {linkedExec.status.toLowerCase()} execution on {linkedExec.executedOn}{linkedExec.tester ? ` by ${linkedExec.tester}` : ''}.</div>}
        <TextInput label="Defect title" value={d.title ?? ''} onChange={set('title')} error={errors.title} required wide />
        <TextInput label="Ticket link" value={d.ticketUrl ?? ''} onChange={set('ticketUrl')} error={errors.ticketUrl} wide placeholder="https://yourteam.atlassian.net/browse/APP-123 or a Trello / Linear / GitHub link" hint="Optional: opens the ticket in Jira, Trello or any tracker." />
        <Field label="Module" required error={errors.module}>
          {(id) => (
            <>
              <input id={id} list="defect-modules" value={d.module ?? ''} aria-invalid={!!errors.module} onChange={(e) => set('module')(e.target.value)} />
              <datalist id="defect-modules">{modules.map((m) => <option key={m} value={m} />)}</datalist>
            </>
          )}
        </Field>
        <Field label="Found in" required error={errors.environmentId}>
          {(id) => (
            <select id={id} value={d.environmentId ?? ''} onChange={(e) => set('environmentId')(e.target.value)}>
              {project?.environments
                .filter((e) => !(isReleased(project) && e.id === project.currentEnvId) || e.id === initial.environmentId)
                .map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
            </select>
          )}
        </Field>
        <TextInput label="Environment details" value={d.environment ?? ''} onChange={set('environment')} error={errors.environment} required placeholder="e.g. build 2.4.1, Chrome 131 on Windows 11" />
        <Select label="Severity" value={d.severity ?? ''} options={SEVERITIES} onChange={set('severity')} error={errors.severity} required />
        <Select label="Priority" value={d.priority ?? ''} options={PRIORITIES} onChange={set('priority')} error={errors.priority} required />
        <Select label="Defect status" value={d.status ?? ''} options={DEFECT_STATUSES} onChange={set('status')} error={errors.status} required />
        <TextArea label="Description" value={d.description ?? ''} onChange={set('description')} rows={2} />
        <TextArea label="Preconditions" value={d.preconditions ?? ''} onChange={set('preconditions')} rows={2} />
        <TextArea label="Steps to reproduce" value={d.stepsToReproduce ?? ''} onChange={set('stepsToReproduce')} error={errors.stepsToReproduce} required rows={4} />
        <TextArea label="Expected result" value={d.expectedResult ?? ''} onChange={set('expectedResult')} error={errors.expectedResult} required rows={2} />
        <TextArea label="Actual result" value={d.actualResult ?? ''} onChange={set('actualResult')} error={errors.actualResult} required rows={2} />
        <EvidenceInput value={d.evidence} onChange={(a) => set('evidence')(a)} error={errors.evidence} />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

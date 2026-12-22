import { useState } from 'react';
import { envName } from '../domain/environments';
import { todayIso } from '../domain/ids';
import type { Defect } from '../domain/types';
import type { ValidationErrors } from '../domain/validation';
import { retestDefect } from '../store/operations';
import { Detail, Field, Modal, TextArea, TextInput } from './components';
import { useStore } from './store';

const TESTER_KEY = 'testpilot:tester';

/**
 * Retest a defect from the Defects page. The result is recorded against the linked
 * test case in the current environment; Passed closes the defect, Failed reopens it.
 */
export function RetestDialog({ defect, onClose }: { defect: Defect; onClose: () => void }) {
  const { data, project, apply } = useStore();
  const tc = data.testCases.find((t) => t.id === defect.testCaseId);
  const [status, setStatus] = useState<'Passed' | 'Failed' | undefined>();
  const [actualResult, setActualResult] = useState('');
  const [notes, setNotes] = useState('');
  const [remark, setRemark] = useState('');
  const [tester, setTester] = useState(() => {
    try { return localStorage.getItem(TESTER_KEY) || project?.qaEngineer || ''; } catch { return project?.qaEngineer ?? ''; }
  });
  const [executedOn, setExecutedOn] = useState(todayIso());
  const [errors, setErrors] = useState<ValidationErrors>({});

  const submit = () => {
    if (!status) return setErrors({ status: 'Choose Passed or Failed' });
    const r = apply(
      (d) => retestDefect(d, defect.id, { status, remark, actualResult, notes, tester, executedOn }),
      status === 'Passed' ? `${defect.bugId} retest passed: closed` : `${defect.bugId} retest failed: reopened`,
    );
    if (r.errors) return setErrors(r.errors);
    try { if (tester) localStorage.setItem(TESTER_KEY, tester); } catch { /* ignore */ }
    onClose();
  };

  return (
    <Modal
      title={`Retest ${defect.bugId}`}
      onClose={onClose}
      size="lg"
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}>Save retest</button></>}
    >
      <p className="muted small">
        Retesting in <b className="env-tag">{envName(project, project?.currentEnvId)}</b>
        {tc ? <> · recorded as a run of <span className="mono">{tc.caseId}</span></> : ' · not linked to a test case, so only the defect status changes'}
      </p>
      <dl className="details stacked-details">
        <Detail label="Steps to reproduce" value={<pre>{defect.stepsToReproduce}</pre>} />
        <Detail label="Expected result" value={<pre>{defect.expectedResult}</pre>} />
        <Detail label="Originally" value={<pre>{defect.actualResult}</pre>} />
      </dl>
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
        {(errors.testCaseId || errors.status) && <div className="form-error wide" role="alert">{errors.testCaseId ?? errors.status}</div>}
        <fieldset className={`status-pick wide${errors.status ? ' has-error' : ''}`}>
          <legend>Retest result <span className="req">*</span></legend>
          {(['Passed', 'Failed'] as const).map((s) => (
            <label key={s} className={`status-opt s-${s.toLowerCase()}${status === s ? ' on' : ''}`}>
              <input type="radio" name="retest" value={s} checked={status === s} onChange={() => setStatus(s)} />
              {s === 'Passed' ? 'Passed – bug is fixed' : 'Failed – still broken'}
            </label>
          ))}
        </fieldset>
        <TextArea label="Actual Result" value={actualResult} onChange={setActualResult} error={errors.actualResult} required={status === 'Failed'} rows={2} placeholder={status === 'Passed' ? 'Optional' : 'What still happens'} />
        <TextArea label="Run notes" value={notes} onChange={setNotes} rows={2} placeholder={`Retest of ${defect.bugId}, build…`} />
        <TextArea
          label="Remark"
          value={remark}
          onChange={setRemark}
          error={errors.remark}
          required
          rows={3}
          placeholder={status === 'Failed' ? 'What you checked and why it is still failing' : 'What you checked and confirmed, e.g. "Retested on build 2.4.1 in Chrome and Safari: fixed."'}
        />
        <Field label="Retest date" required error={errors.executedOn}>
          {(id) => <input id={id} type="date" max={todayIso()} value={executedOn} onChange={(e) => setExecutedOn(e.target.value)} />}
        </Field>
        <TextInput label="Retested by" value={tester} onChange={setTester} error={errors.tester} required hint="The remark is signed with this name." />
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

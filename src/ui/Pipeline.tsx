import { useMemo, useState } from 'react';
import { arrivedAt, envName, envPosition, isReleased, releaseMove, releaseReadiness, resultsEnvId, signOffDraft, testedEnvironments } from '../domain/environments';
import type { Project } from '../domain/types';
import { moveToNextEnvironment } from '../store/operations';
import { formatDateTime, formatDuration, stageTimeline } from '../domain/activity';
import { Modal, TextArea, TextInput } from './components';
import { useStore } from './store';


/** Dev → UAT → Production steps, with the current one highlighted. */
export function StageSteps({ project, compact }: { project: Project; compact?: boolean }) {
  const { index } = envPosition(project);
  return (
    <ol className={`stages${compact ? ' compact' : ''}`} aria-label="Environments">
      {project.environments.map((e, i) => (
        <li key={e.id} className={i < index ? 'done' : i === index ? 'current' : 'todo'} aria-current={i === index ? 'step' : undefined}>
          <span className="stage-dot" aria-hidden="true">{i < index ? '✓' : i + 1}</span>
          <span className="stage-name">{e.name}</span>
        </li>
      ))}
    </ol>
  );
}

/**
 * Release pipeline panel: where the project is, what still blocks the move to the
 * next environment, the move itself, and the history of moves.
 */
export function Pipeline({ navigate }: { navigate: (page: 'execution' | 'defects') => void }) {
  const { data, project, projectId } = useStore();
  const [moving, setMoving] = useState(false);
  const readiness = useMemo(() => releaseReadiness(data, projectId), [data, projectId]);
  if (!project) return null;
  const { current, next, final } = envPosition(project);
  const pct = readiness.inScope ? Math.round((readiness.passed / readiness.inScope) * 100) : 0;

  return (
    <section className="panel pipeline" aria-label="Release pipeline">
      <div className="pipeline-head">
        <div>
          <h2>Release pipeline</h2>
          <p className="muted small">
            {final
              ? <>In <b>{current.name}</b> since {formatDateTime(arrivedAt(project))}. This is the final environment.</>
              : <>Testing in <b>{current.name}</b> since {formatDateTime(arrivedAt(project))}. When everything passes and the developer has deployed, move the project to <b>{next!.name}</b>.</>}
          </p>
        </div>
        {!final && (
          <button className="btn primary" disabled={!readiness.ready} onClick={() => setMoving(true)} title={readiness.ready ? undefined : 'Resolve the items below first'}>
            Move to {next!.name} →
          </button>
        )}
      </div>
      <StageSteps project={project} />

      {final ? (
        <ReleaseNote project={project} />
      ) : (
        <div className="readiness">
          <div className="readiness-bar" aria-label={`${readiness.passed} of ${readiness.inScope} passed in ${current.name}`}>
            <span style={{ width: `${pct}%` }} />
          </div>
          <p className="small">
            <b>{readiness.passed} of {readiness.inScope}</b> test cases passed in {current.name}
            {readiness.openDefects.length > 0 && <> · <b>{readiness.openDefects.length}</b> open defect{readiness.openDefects.length > 1 ? 's' : ''}</>}
          </p>
          {readiness.ready ? (
            <p className="ready-note">✓ Ready to move to {next!.name}.</p>
          ) : (
            <ul className="blockers" aria-label="Blockers">
              {readiness.blockers.map((b) => <li key={b}>{b}</li>)}
            </ul>
          )}
          {!readiness.ready && (
            <div className="actions">
              {(readiness.notExecuted.length > 0 || readiness.failed.length > 0 || readiness.blocked.length > 0) && <button className="btn small" onClick={() => navigate('execution')}>Go to test execution</button>}
              {readiness.openDefects.length > 0 && <button className="btn small" onClick={() => navigate('defects')}>Review open defects</button>}
            </div>
          )}
        </div>
      )}

      <Timeline project={project} />
      {moving && next && <MoveDialog project={project} to={next.name} onClose={() => setMoving(false)} />}
    </section>
  );
}

/** Sidebar switch: look back at an earlier environment's results across every page. */
export function EnvSwitcher() {
  const { project, viewEnvId, setViewEnvId } = useStore();
  if (!project) return null;
  const envs = testedEnvironments(project);
  if (envs.length < 2) return null;
  return (
    <label className="env-switch">
      <span>Viewing results from</span>
      <select value={viewEnvId} onChange={(e) => setViewEnvId(e.target.value)} aria-label="Viewing results from">
        {envs.map((e) => <option key={e.id} value={e.id}>{e.name}{e.id === resultsEnvId(project) ? (isReleased(project) ? ' (final)' : ' (current)') : ''}</option>)}
      </select>
    </label>
  );
}

/** Shown on pages while looking back at an earlier environment. */
export function PastEnvBanner() {
  const { project, viewEnvId, setViewEnvId, viewingPast } = useStore();
  if (!project || !viewingPast) return null;
  const span = stageTimeline(project).find((x) => x.envId === viewEnvId);
  const back = resultsEnvId(project);
  return (
    <div className="callout past" role="status">
      <span>
        <b>Looking back at {envName(project, viewEnvId)}</b>
        {span?.enteredAt && <> ({formatDateTime(span.enteredAt)}{span.leftAt ? ` – ${formatDateTime(span.leftAt)}` : ''})</>}. Read-only: these are the results and runs recorded there.
      </span>
      <button className="btn small" onClick={() => setViewEnvId(back)}>Back to {envName(project, back)}</button>
    </div>
  );
}

/** Time frame of each environment: entered, left, time spent, who moved and approved it. */
function Timeline({ project }: { project: Project }) {
  const spans = stageTimeline(project);
  return (
    <details className="stage-history" open={project.stageHistory.length > 0}>
      <summary>Timeline ({project.stageHistory.length} move{project.stageHistory.length === 1 ? '' : 's'})</summary>
      <div className="table-wrap">
        <table className="table compact timeline">
          <thead><tr><th>Environment</th><th>Entered</th><th>Left</th><th>Time spent</th><th>Moved by (developer)</th><th>Approved by (QA)</th><th>Sign-off summary</th></tr></thead>
          <tbody>
            {spans.map((x) => (
              <tr key={x.envId} className={x.state}>
                <td><b>{x.name}</b>{x.state === 'current' && <div className="muted small">current</div>}</td>
                <td className="nowrap">{x.enteredAt ? formatDateTime(x.enteredAt) : '—'}</td>
                <td className="nowrap">{x.leftAt ? formatDateTime(x.leftAt) : '—'}</td>
                <td className="nowrap">{x.durationMs !== undefined ? <>{formatDuration(x.durationMs)}{x.state === 'current' && ' so far'}</> : '—'}</td>
                <td>{x.movedBy || '—'}</td>
                <td>{x.approvedBy || '—'}</td>
                <td className="wrap sign-off">{x.note || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="hint">🔒 Moves can't be edited or undone. Every change is also in the Activity log.</p>
    </details>
  );
}

/** Release details: when, who moved and approved it, and the sign-off summary. */
function ReleaseNote({ project }: { project: Project }) {
  const m = releaseMove(project);
  return (
    <div className="pipeline-live">
      <p>✓ Released to {envName(project, project.currentEnvId)}{m && <> on {formatDateTime(m.at)}</>}. No testing happens in production: the test cases and bugs below are as they were signed off.</p>
      {m && (
        <p className="muted small">
          {m.by && <>Moved by <b>{m.by}</b> (developer)</>}{m.confirmedBy && <> · approved by <b>{m.confirmedBy}</b> (QA)</>}
          {m.note && <span className="sign-off"><br />{m.note}</span>}
        </p>
      )}
    </div>
  );
}

/** On working pages of a released project: nothing more is tested. */
export function ReleasedBanner() {
  const { project } = useStore();
  if (!project || !isReleased(project)) return null;
  const m = releaseMove(project);
  return (
    <div className="callout pass ready-banner" role="status">
      <span>
        <b>✓ Released to {envName(project, project.currentEnvId)}{m && <> on {formatDateTime(m.at)}</>}</b>
        {m?.confirmedBy && <> · approved by {m.confirmedBy}</>}. These test cases and bugs are live; no testing happens in production.
      </span>
    </div>
  );
}

/** Shown on working pages once nothing blocks the move, so testers don't have to go back to the Overview. */
export function ReadyBanner() {
  const { data, project, projectId } = useStore();
  const [moving, setMoving] = useState(false);
  const ready = useMemo(() => releaseReadiness(data, projectId).ready, [data, projectId]);
  if (!project || !ready) return null;
  const { current, next } = envPosition(project);
  if (!next) return null;
  return (
    <div className="callout pass ready-banner" role="status">
      <span><b>Everything passed in {current.name} and all bugs are closed.</b> Add a sign-off summary and move the project to {next.name}.</span>
      <button className="btn primary" onClick={() => setMoving(true)}>Move to {next.name} →</button>
      {moving && <MoveDialog project={project} to={next.name} onClose={() => setMoving(false)} />}
    </div>
  );
}

export function MoveDialog({ project, to, onClose }: { project: Project; to: string; onClose: () => void }) {
  const { data, apply, account } = useStore();
  // The developer deploys and moves the build; the QA engineer approves it.
  const [by, setBy] = useState('');
  const [confirmedBy, setConfirmedBy] = useState(project.qaEngineer || (account?.kind === 'cloud' ? account.email : ''));
  const [note, setNote] = useState(() => signOffDraft(data, project.id));
  const [error, setError] = useState<string>();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const from = envPosition(project).current.name;
  const isLast = project.environments[project.environments.length - 1].name === to;

  const submit = () => {
    const r = apply((d) => moveToNextEnvironment(d, project.id, { by, confirmedBy, note }), `${project.name} moved to ${to}`);
    if (r.errors) {
      const { stage, ...fields } = r.errors;
      setErrors(fields);
      return setError(stage);
    }
    onClose();
  };

  return (
    <Modal
      title={`Move to ${to}`}
      onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}>Move to {to}</button></>}
    >
      <p>
        Every test case passed in {from} and there are no open defects. {isLast
          ? <>Moving to <b>{to}</b> releases the project: its test cases and bugs are marked as in {to}. No testing happens in {to}, so recording results stops here.</>
          : <>In <b>{to}</b> the same test cases start again as <i>Not executed</i>, so you test the release again there. {from} results are kept.</>}
      </p>
      <p className="hint">Confirm with the developer that the build is deployed to {to} before you move.</p>
      {error && <div className="form-error" role="alert" style={{ whiteSpace: 'pre-line' }}>{error}</div>}
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <TextInput label="Moved by (developer)" value={by} onChange={setBy} error={errors.by} required placeholder="Developer who deployed it" />
        <TextInput label="Approved by (QA engineer)" value={confirmedBy} onChange={setConfirmedBy} error={errors.confirmedBy} required />
        <TextArea label="Sign-off summary" value={note} onChange={setNote} error={errors.note} rows={4} required placeholder={`What was tested in ${from} and confirmed before moving to ${to}`} />
        <p className="hint wide">Both names, the summary and the date and time are saved permanently in the timeline and the Activity log: this move can't be edited or undone.</p>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

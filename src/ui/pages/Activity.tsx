import { useCallback, useEffect, useMemo, useState } from 'react';
import { describeEntry, formatDateTime, stageTimeline, type ActivityEntity, type ActivityEntry } from '../../domain/activity';
import { Empty, FilterSelect } from '../components';
import { useStore } from '../store';

const PAGE = 100;
const TYPES: Record<string, ActivityEntity> = { Projects: 'project', 'Test cases': 'testCase', Runs: 'execution', Defects: 'defect', PRDs: 'prd' };

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Loads activity newest first, with "load older" paging and refresh after each save. */
function useActivity(q: { projectId?: string; recordId?: string }) {
  const { loadActivity, activityVersion, notify } = useStore();
  const [entries, setEntries] = useState<ActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(false);
  const { projectId, recordId } = q;

  useEffect(() => {
    let live = true;
    setLoading(true);
    loadActivity({ projectId, recordId, limit: PAGE }).then(
      (list) => { if (live) { setEntries(list); setMore(list.length === PAGE); } },
      (e) => notify(`Could not load the activity log: ${(e as Error).message}`, 'error'),
    ).finally(() => live && setLoading(false));
    return () => { live = false; };
  }, [loadActivity, projectId, recordId, activityVersion, notify]);

  const loadOlder = useCallback(async () => {
    const last = entries[entries.length - 1];
    if (!last) return;
    const list = await loadActivity({ projectId, recordId, beforeId: last.id, limit: PAGE });
    setEntries((e) => [...e, ...list]);
    setMore(list.length === PAGE);
  }, [entries, loadActivity, projectId, recordId]);

  return { entries, loading, more, loadOlder };
}

function EntryList({ entries }: { entries: ActivityEntry[] }) {
  const { data } = useStore();
  let lastDay = '';
  return (
    <ol className="activity-list">
      {entries.map((e) => {
        const d = describeEntry(e, data);
        const heading = day(e.at) !== lastDay ? (lastDay = day(e.at)) : null;
        return (
          <li key={e.id} className={`activity act-${e.action}`}>
            {heading && <div className="activity-day">{heading}</div>}
            <div className="activity-row">
              <time dateTime={e.at} className="activity-time" title={new Date(e.at).toString()}>{time(e.at)}</time>
              <div>
                <div className="activity-title">{d.title}</div>
                {d.details.length > 0 && <ul className="activity-details">{d.details.map((x, i) => <li key={i}>{x}</li>)}</ul>}
                <div className="activity-actor">{e.actor || 'Unknown user'}</div>
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

/** Read-only log of everything that happened in a project. */
export function Activity() {
  const { project, projectId } = useStore();
  const [scope, setScope] = useState<'project' | 'all'>('project');
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [during, setDuring] = useState('');
  const { entries, loading, more, loadOlder } = useActivity({ projectId: scope === 'project' ? projectId : undefined });
  const { data } = useStore();

  const spans = useMemo(() => (project ? stageTimeline(project).filter((x) => x.enteredAt) : []), [project]);
  const span = spans.find((x) => x.envId === during);

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return entries.filter((e) => {
      if (type && e.entity !== TYPES[type]) return false;
      // Everything that happened while the project was in that environment (up to the move out).
      if (span && (e.at < span.enteredAt! || (span.leftAt && e.at > span.leftAt))) return false;
      if (!q) return true;
      const d = describeEntry(e, data);
      return `${e.label} ${e.actor} ${d.title} ${d.details.join(' ')}`.toLowerCase().includes(q);
    });
  }, [entries, type, search, data, span]);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Activity log</h1>
          <p className="muted">Everything that happened{scope === 'project' && project ? ` in ${project.name}` : ''}, newest first, with the date, time and who did it.</p>
          <p className="small read-only-note">🔒 Read-only: entries are recorded automatically and can't be edited or deleted.</p>
        </div>
      </header>
      <section className="filters" aria-label="Activity filters">
        <label className="filter search">
          <span>Search</span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ID, name, change…" aria-label="Search activity" />
        </label>
        <label className="filter">
          <span>Show</span>
          <select value={scope} onChange={(e) => setScope(e.target.value as 'project' | 'all')} aria-label="Scope">
            <option value="project">This project</option>
            <option value="all">All projects</option>
          </select>
        </label>
        <FilterSelect label="Type" value={type} options={Object.keys(TYPES)} onChange={setType} />
        {scope === 'project' && spans.length > 1 && (
          <label className="filter">
            <span>During</span>
            <select value={during} onChange={(e) => setDuring(e.target.value)} aria-label="During environment">
              <option value="">All environments</option>
              {spans.map((x) => <option key={x.envId} value={x.envId}>{x.name} ({formatDateTime(x.enteredAt!)}{x.leftAt ? ` – ${formatDateTime(x.leftAt)}` : ' – now'})</option>)}
            </select>
          </label>
        )}
      </section>
      {loading && !entries.length ? (
        <p className="muted">Loading…</p>
      ) : shown.length === 0 ? (
        <Empty title="No activity yet">Changes to projects, test cases, runs and defects are recorded here as they happen.</Empty>
      ) : (
        <div className="panel">
          <EntryList entries={shown} />
          {more && <button className="btn" onClick={loadOlder}>Load older activity</button>}
        </div>
      )}
    </div>
  );
}

/** History of one record (a defect or test case), for its detail view. */
export function RecordHistory({ recordId }: { recordId: string }) {
  const { entries, loading, more, loadOlder } = useActivity({ recordId });
  return (
    <details className="record-history">
      <summary>History {loading ? '' : `(${entries.length}${more ? '+' : ''})`}</summary>
      {entries.length === 0 ? <p className="muted small">{loading ? 'Loading…' : 'No recorded changes.'}</p> : <EntryList entries={entries} />}
      {more && <button className="btn small" onClick={loadOlder}>Load older</button>}
      <p className="hint">🔒 Read-only record of every change, with date, time and who made it.</p>
    </details>
  );
}

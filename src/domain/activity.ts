// Activity log: what changed, when and by whom. When signed in, entries are written by a
// database trigger (supabase/migrations/*_activity_log.sql) and can't be changed or
// deleted; in demo mode the same entries are produced here by diffing snapshots.
import type { AppData, Project } from './types';

export type ActivityEntity = 'project' | 'testCase' | 'execution' | 'defect' | 'prd';
export type ActivityAction = 'created' | 'updated' | 'deleted';

export interface ActivityEntry {
  id: string;
  /** ISO timestamp (server time when signed in). */
  at: string;
  actor: string;
  projectId: string;
  entity: ActivityEntity;
  recordId: string;
  /** Human-facing name: project name, Test Case ID, Bug ID, or the run's Test Case ID. */
  label: string;
  action: ActivityAction;
  /** updated: { field: [old, new] }; created / deleted: the whole record. */
  changes: Record<string, unknown>;
}

const COLLECTIONS: [keyof Omit<AppData, 'version'>, ActivityEntity][] = [
  ['projects', 'project'],
  ['prds', 'prd'],
  ['testCases', 'testCase'],
  ['executions', 'execution'],
  ['defects', 'defect'],
];

type Rec = { id: string; projectId?: string } & Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

function labelOf(entity: ActivityEntity, r: Rec, data: AppData): string {
  if (entity === 'project') return String(r.name ?? '');
  if (entity === 'testCase') return String(r.caseId ?? '');
  if (entity === 'defect') return String(r.bugId ?? '');
  if (entity === 'prd') return String(r.title ?? '');
  return data.testCases.find((t) => t.id === r.testCaseId)?.caseId ?? String(r.testCaseId ?? '');
}

/** Entries describing how `next` differs from `prev`. Mirrors the database trigger. */
export function diffActivity(prev: AppData, next: AppData, actor: string, at: string, newId: () => string): ActivityEntry[] {
  const out: ActivityEntry[] = [];
  for (const [key, entity] of COLLECTIONS) {
    const before = new Map((prev[key] as unknown as Rec[]).map((r) => [r.id, r]));
    const after = new Map((next[key] as unknown as Rec[]).map((r) => [r.id, r]));
    const entry = (r: Rec, action: ActivityAction, changes: Record<string, unknown>, data: AppData): ActivityEntry => ({
      id: newId(), at, actor, entity, action, changes, recordId: r.id,
      projectId: entity === 'project' ? r.id : String(r.projectId ?? ''),
      label: labelOf(entity, r, data),
    });
    for (const [id, r] of after) {
      const old = before.get(id);
      if (!old) { out.push(entry(r, 'created', { ...r }, next)); continue; }
      const changes: Record<string, unknown> = {};
      for (const k of new Set([...Object.keys(old), ...Object.keys(r)])) {
        if (k !== 'updatedAt' && !same(old[k], r[k])) changes[k] = [old[k] ?? null, r[k] ?? null];
      }
      if (Object.keys(changes).length) out.push(entry(r, 'updated', changes, next));
    }
    for (const [id, r] of before) if (!after.has(id)) out.push(entry(r, 'deleted', { ...r }, prev));
  }
  return out;
}

// ---------------------------------------------------------------- reading entries

const toCamel = (k: string) => k.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());

/** Database row -> entry (columns and change keys arrive in snake_case). */
export function entryFromRow(row: Record<string, unknown>): ActivityEntry {
  const changes: Record<string, unknown> = {};
  for (const [k, v] of Object.entries((row.changes as Record<string, unknown>) ?? {})) changes[toCamel(k)] = v;
  return {
    id: String(row.id),
    at: new Date(String(row.at)).toISOString(),
    actor: String(row.actor ?? ''),
    projectId: String(row.project_id ?? ''),
    entity: row.entity as ActivityEntity,
    recordId: String(row.record_id ?? ''),
    label: String(row.label ?? ''),
    action: row.action as ActivityAction,
    changes,
  };
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Name', description: 'Description', qaEngineer: 'QA engineer', modules: 'Modules', environments: 'Environments',
  caseId: 'Test Case ID', module: 'Module', feature: 'Feature', scenario: 'Scenario', preconditions: 'Preconditions',
  steps: 'Steps', testData: 'Test data', expectedResult: 'Expected result', priority: 'Priority', type: 'Test type',
  status: 'Status', actualResult: 'Actual result', notes: 'Notes', tester: 'Tester', executedOn: 'Executed on',
  environmentId: 'Environment', evidence: 'Evidence', bugId: 'Bug ID', title: 'Title', stepsToReproduce: 'Steps to reproduce',
  severity: 'Severity', environment: 'Environment details', testCaseId: 'Linked test case', executionId: 'Linked run',
  ticketUrl: 'Ticket link', content: 'Requirements text', prdId: 'PRD',
};
const HIDDEN = new Set(['id', 'projectId', 'createdAt', 'updatedAt', 'recordedAt', 'userId', 'stageHistory', 'currentEnvId', 'remarks']);

const ENTITY_NAMES: Record<ActivityEntity, string> = { project: 'project', testCase: 'test case', execution: 'run', defect: 'defect', prd: 'PRD' };

/** Turns an entry into readable sentences, resolving ids to names where it can. */
export function describeEntry(entry: ActivityEntry, data: AppData): { title: string; details: string[] } {
  // A run deleted along with its test case can't be labelled by the database: use what we know.
  const e = entry.entity === 'execution' && entry.label === (entry.changes as { testCaseId?: string }).testCaseId
    ? { ...entry, label: data.testCases.find((t) => t.id === entry.label)?.caseId ?? 'a deleted test case' }
    : entry;
  const project = data.projects.find((p) => p.id === e.projectId);
  const env = (id: unknown) => (typeof id === 'string' && project?.environments.find((x) => x.id === id)?.name) || (id ? String(id) : '—');
  const text = (v: unknown, field?: string): string => {
    if (v === null || v === undefined || v === '') return '—';
    if (field === 'environmentId') return env(v);
    if (field === 'prdId') return data.prds.find((p) => p.id === v)?.title ?? 'a deleted PRD';
    if (field === 'content') return `${String(v).length.toLocaleString()} characters`;
    if (field === 'testCaseId') return data.testCases.find((t) => t.id === v)?.caseId ?? String(v);
    if (field === 'evidence') return (v as { name?: string }).name ?? 'file';
    if (field === 'environments' && Array.isArray(v)) return v.map((x: { name?: string }) => x.name).join(' → ');
    if (Array.isArray(v)) return v.join(', ');
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return s.length > 90 ? `${s.slice(0, 87)}…` : s;
  };
  const c = e.changes;

  if (e.action === 'created') {
    const title =
      e.entity === 'execution' ? `Recorded a run of ${e.label}: ${text(c.status)} in ${env(c.environmentId)}`
      : e.entity === 'defect' ? `Raised ${e.label} (${text(c.severity)}) in ${env(c.environmentId)}: ${text(c.title)}`
      : e.entity === 'testCase' ? `Created test case ${e.label}: ${text(c.scenario)}`
      : e.entity === 'prd' ? `Added PRD ${e.label}`
      : `Created project ${e.label}`;
    return { title, details: [] };
  }
  if (e.action === 'deleted') {
    return { title: `Deleted ${ENTITY_NAMES[e.entity]} ${e.label}${e.entity === 'execution' ? ` (${text(c.status)} on ${text(c.executedOn)})` : ''}`, details: [] };
  }

  const details: string[] = [];
  let title = `Updated ${ENTITY_NAMES[e.entity]} ${e.label}`;
  const pair = (k: string) => (Array.isArray(c[k]) ? (c[k] as unknown[]) : [undefined, c[k]]);

  if (c.stageHistory || c.currentEnvId) {
    type Move = { from: string; to: string; by?: string; confirmedBy?: string; note?: string };
    const [oldH, newH] = pair('stageHistory') as [Move[] | null, Move[] | null];
    const added = (newH ?? []).slice((oldH ?? []).length);
    for (const m of added) {
      title = `Moved ${e.label} from ${env(m.from)} to ${env(m.to)}`;
      if (m.by) details.push(`Moved by ${m.by}`);
      if (m.confirmedBy) details.push(`Approved by ${m.confirmedBy}`);
      if (m.note) details.push(`Sign-off: ${m.note}`);
    }
  }
  if (c.remarks) {
    type R = { text: string; by: string; context?: string };
    const [oldR, newR] = pair('remarks') as [R[] | null, R[] | null];
    for (const r of (newR ?? []).slice((oldR ?? []).length)) details.push(`Remark by ${r.by}${r.context ? ` (${r.context})` : ''}: “${text(r.text)}”`);
  }
  for (const [k, v] of Object.entries(c)) {
    if (HIDDEN.has(k)) continue;
    const [from, to] = v as unknown[];
    details.push(`${FIELD_LABELS[k] ?? k}: ${text(from, k)} → ${text(to, k)}`);
  }
  return { title, details };
}

// ---------------------------------------------------------------- time frames

export const formatDateTime = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** "3 days 4 h", "5 h 12 min", "under a minute". */
export function formatDuration(ms: number): string {
  if (ms < 60_000) return 'under a minute';
  const min = Math.floor(ms / 60_000);
  const days = Math.floor(min / 1440);
  const hours = Math.floor((min % 1440) / 60);
  const mins = min % 60;
  if (days) return `${days} day${days > 1 ? 's' : ''}${hours ? ` ${hours} h` : ''}`;
  if (hours) return `${hours} h${mins ? ` ${mins} min` : ''}`;
  return `${mins} min`;
}

export interface StageSpan {
  envId: string;
  name: string;
  enteredAt?: string;
  leftAt?: string;
  /** Time spent, or time so far for the current environment. */
  durationMs?: number;
  movedBy?: string;
  approvedBy?: string;
  note?: string;
  state: 'done' | 'current' | 'todo';
}

/** When the project entered and left each environment, and how long it spent there. */
export function stageTimeline(p: Project, now: Date = new Date()): StageSpan[] {
  const currentIndex = Math.max(0, p.environments.findIndex((e) => e.id === p.currentEnvId));
  return p.environments.map((env, i) => {
    const arrival = [...p.stageHistory].reverse().find((m) => m.to === env.id);
    const departure = [...p.stageHistory].reverse().find((m) => m.from === env.id);
    const enteredAt = i === 0 ? p.createdAt : arrival?.at;
    const state = i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'todo';
    const leftAt = state === 'done' ? departure?.at : undefined;
    const end = leftAt ?? (state === 'current' ? now.toISOString() : undefined);
    const last = i === p.environments.length - 1 && i > 0;
    return {
      envId: env.id,
      name: env.name,
      enteredAt: state === 'todo' ? undefined : enteredAt,
      leftAt,
      // Production is the end of the line: no "time spent" there.
      durationMs: enteredAt && end && !(last && state === 'current') ? Date.parse(end) - Date.parse(enteredAt) : undefined,
      movedBy: arrival?.by,
      approvedBy: arrival?.confirmedBy,
      note: arrival?.note,
      state,
    };
  });
}

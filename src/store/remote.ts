// Supabase persistence. The app keeps working on an in-memory AppData snapshot with the
// same pure, validated operations as before; this module turns the difference between the
// last snapshot the server confirmed and the current one into row upserts and deletes.

import type { SupabaseClient } from '@supabase/supabase-js';
import { emptyData, type AppData, type Attachment } from '../domain/types';
import { uid } from '../domain/ids';
import { normaliseData } from '../domain/environments';
import { entryFromRow, type ActivityEntry } from '../domain/activity';

type Row = Record<string, unknown>;
type AnyRecord = Record<string, unknown>;
type Collection = 'projects' | 'prds' | 'testCases' | 'executions' | 'defects';

interface TableSpec {
  table: string;
  key: Collection;
  fields: string[];
  /** Fields that may be absent; stored as SQL null. Every other missing field is stored as ''. */
  optional: string[];
  timestamps: string[];
}

/** Parents before children: the order rows are saved in (deletes run in reverse). */
export const TABLES: TableSpec[] = [
  {
    table: 'projects',
    key: 'projects',
    fields: ['id', 'name', 'description', 'qaEngineer', 'modules', 'environments', 'currentEnvId', 'stageHistory', 'createdAt'],
    optional: [],
    timestamps: ['createdAt'],
  },
  {
    table: 'prds',
    key: 'prds',
    fields: ['id', 'projectId', 'title', 'ticketUrl', 'content', 'createdAt', 'updatedAt'],
    optional: [],
    timestamps: ['createdAt', 'updatedAt'],
  },
  {
    table: 'test_cases',
    key: 'testCases',
    fields: ['id', 'projectId', 'caseId', 'module', 'feature', 'scenario', 'preconditions', 'steps', 'testData', 'expectedResult', 'priority', 'type', 'status', 'prdId', 'createdAt', 'updatedAt'],
    optional: ['prdId'],
    timestamps: ['createdAt', 'updatedAt'],
  },
  {
    table: 'executions',
    key: 'executions',
    fields: ['id', 'projectId', 'testCaseId', 'status', 'actualResult', 'notes', 'tester', 'executedOn', 'environmentId', 'recordedAt', 'updatedAt', 'evidence'],
    optional: ['evidence'],
    timestamps: ['recordedAt', 'updatedAt'],
  },
  {
    table: 'defects',
    key: 'defects',
    fields: ['id', 'projectId', 'bugId', 'title', 'description', 'module', 'preconditions', 'stepsToReproduce', 'expectedResult', 'actualResult', 'severity', 'priority', 'environment', 'environmentId', 'status', 'remarks', 'ticketUrl', 'evidence', 'testCaseId', 'executionId', 'createdAt', 'updatedAt'],
    optional: ['evidence', 'testCaseId', 'executionId'],
    timestamps: ['createdAt', 'updatedAt'],
  },
];

export const EVIDENCE_BUCKET = 'evidence';
const PAGE_SIZE = 1000;
const WRITE_CHUNK = 500;

export const toSnake = (k: string) => k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/** App record -> database row (only known columns, so stray keys in imported files are ignored). */
export function toRow(spec: TableSpec, rec: AnyRecord, userId: string): Row {
  const row: Row = { user_id: userId };
  for (const f of spec.fields) {
    const v = rec[f];
    row[toSnake(f)] = v === undefined || v === null ? (spec.optional.includes(f) ? null : '') : v;
  }
  return row;
}

/** Database row -> app record. SQL nulls become absent optional fields; timestamps become ISO strings. */
export function fromRow(spec: TableSpec, row: Row): AnyRecord {
  const rec: AnyRecord = {};
  for (const f of spec.fields) {
    const v = row[toSnake(f)];
    if (v === null || v === undefined) {
      if (!spec.optional.includes(f)) rec[f] = '';
      continue;
    }
    rec[f] = spec.timestamps.includes(f) ? new Date(v as string).toISOString() : v;
  }
  return rec;
}

export interface TableChanges {
  table: string;
  upserts: Row[];
  deletes: string[];
}

/** Rows to write and ids to delete so the server matches `next`, given it currently matches `prev`. */
export function diffData(prev: AppData, next: AppData, userId: string): TableChanges[] {
  return TABLES.map((spec) => {
    const before = new Map<string, string>();
    for (const r of prev[spec.key] as unknown as AnyRecord[]) before.set(String(r.id), JSON.stringify(toRow(spec, r, userId)));
    const upserts: Row[] = [];
    const seen = new Set<string>();
    for (const r of next[spec.key] as unknown as AnyRecord[]) {
      const row = toRow(spec, r, userId);
      seen.add(String(r.id));
      if (before.get(String(r.id)) !== JSON.stringify(row)) upserts.push(row);
    }
    const deletes = [...before.keys()].filter((id) => !seen.has(id));
    return { table: spec.table, upserts, deletes };
  });
}

/** Evidence files referenced by the data (signed-in uploads only). */
export function evidencePaths(data: AppData): Set<string> {
  const paths = new Set<string>();
  for (const x of [...data.executions, ...data.defects]) if (x.evidence?.path) paths.add(x.evidence.path);
  return paths;
}

const chunks = <T,>(list: T[], size: number) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

/** Turn a Postgres / PostgREST error into something a tester can act on. */
export function describeError(e: unknown): string {
  const err = e as { code?: string; message?: string };
  if (err?.code === '23505') return 'that ID already exists';
  if (err?.code === '23503') return 'a linked record no longer exists';
  if (err?.code === '23514') return 'a required field is missing or invalid';
  if (err?.message?.includes('Failed to fetch')) return 'you appear to be offline';
  return err?.message ?? String(e);
}

export class RemoteBackend {
  constructor(
    private readonly client: SupabaseClient,
    readonly userId: string,
  ) {}

  /** Load the signed-in user's whole workspace. */
  async load(): Promise<AppData> {
    const data = emptyData();
    for (const spec of TABLES) {
      const rows: Row[] = [];
      for (let from = 0; ; from += PAGE_SIZE) {
        const { data: page, error } = await this.client
          .from(spec.table)
          .select('*')
          .order('id')
          .range(from, from + PAGE_SIZE - 1);
        if (error) throw error;
        rows.push(...(page as Row[]));
        if (page.length < PAGE_SIZE) break;
      }
      (data[spec.key] as unknown as AnyRecord[]) = rows.map((r) => fromRow(spec, r));
    }
    return normaliseData(data);
  }

  /** Make the server match `next`. Returns the number of rows changed. */
  async push(prev: AppData, next: AppData): Promise<number> {
    const changes = diffData(prev, next, this.userId);
    let count = 0;
    // Deletes first (children before parents), so a deleted ID can be reused straight away.
    for (const c of [...changes].reverse()) {
      for (const ids of chunks(c.deletes, WRITE_CHUNK)) {
        const { error } = await this.client.from(c.table).delete().in('id', ids);
        if (error) throw error;
        count += ids.length;
      }
    }
    // Then saves, parents before children, so links always point at existing rows.
    for (const c of changes) {
      for (const rows of chunks(c.upserts, WRITE_CHUNK)) {
        const { error } = await this.client.from(c.table).upsert(rows, { onConflict: 'user_id,id' });
        if (error) throw error;
        count += rows.length;
      }
    }
    // Tidy up evidence files that nothing refers to any more. Failure here is harmless.
    const stillUsed = evidencePaths(next);
    const orphans = [...evidencePaths(prev)].filter((p) => !stillUsed.has(p));
    if (orphans.length) await this.client.storage.from(EVIDENCE_BUCKET).remove(orphans).catch(() => undefined);
    return count;
  }

  /** Upload an evidence file to the user's private folder. */
  async uploadEvidence(file: File): Promise<Attachment> {
    const safe = file.name.replace(/[^\w.-]+/g, '_').slice(-80) || 'evidence';
    const path = `${this.userId}/${uid()}/${safe}`;
    const type = file.type || 'application/octet-stream';
    const { error } = await this.client.storage.from(EVIDENCE_BUCKET).upload(path, file, { contentType: type, upsert: false });
    if (error) throw error;
    return { name: file.name, type, size: file.size, path };
  }

  /** Read-only activity log written by the database, newest first. */
  async activity(q: { projectId?: string; recordId?: string; beforeId?: string; limit?: number }): Promise<ActivityEntry[]> {
    // Ordered by id: rows written in one save share a timestamp, but ids always increase.
    let query = this.client.from('activity_log').select('*').order('id', { ascending: false }).limit(q.limit ?? 100);
    if (q.projectId) query = query.eq('project_id', q.projectId);
    if (q.recordId) query = query.eq('record_id', q.recordId);
    if (q.beforeId) query = query.lt('id', q.beforeId);
    const { data, error } = await query;
    if (error) throw error;
    return (data as Record<string, unknown>[]).map(entryFromRow);
  }

  /** The signed-in user's current access token, for calling Edge Functions directly. */
  async accessToken(): Promise<string> {
    const { data, error } = await this.client.auth.getSession();
    if (error || !data.session) throw new Error('Your session has expired: sign in again');
    return data.session.access_token;
  }

  /** Calls the "deepseek" Edge Function, which holds the user's key on the server. */
  async ai<T>(body: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.client.functions.invoke('deepseek', { body });
    if (error) {
      // The function answers errors as { error: "readable message" }.
      const ctx = (error as { context?: Response }).context;
      let message = '';
      try {
        message = ctx && typeof ctx.json === 'function' ? String(((await ctx.json()) as { error?: string }).error ?? '') : '';
      } catch {
        /* not JSON */
      }
      if (!message && /Failed to send|Failed to fetch/i.test(error.message)) message = 'AI generation is not available yet: its server function has not been set up';
      throw new Error(message || error.message);
    }
    return data as T;
  }

  /** Short-lived link to a private evidence file. */
  async evidenceUrl(a: Attachment): Promise<string> {
    if (!a.path) throw new Error('This attachment is not stored on the server');
    const { data, error } = await this.client.storage.from(EVIDENCE_BUCKET).createSignedUrl(a.path, 300, a.type.startsWith('image/') ? undefined : { download: a.name });
    if (error) throw error;
    return data.signedUrl;
  }
}

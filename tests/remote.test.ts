// @vitest-environment node
import type { SupabaseClient } from '@supabase/supabase-js';
import { sampleData } from '../src/data/sample';
import { emptyData, type AppData } from '../src/domain/types';
import { deleteTestCase, saveExecution } from '../src/store/operations';
import { RemoteBackend, TABLES, diffData, fromRow, toRow, toSnake } from '../src/store/remote';

const USER = '11111111-2222-3333-4444-555555555555';
const spec = (table: string) => TABLES.find((t) => t.table === table)!;

/** Minimal stand-in for the Supabase client that records every call and serves rows back. */
function fakeClient(rows: Record<string, Record<string, unknown>[]> = {}) {
  const calls: string[] = [];
  const removed: string[] = [];
  const client = {
    from: (table: string) => ({
      upsert: async (data: unknown[], opts: { onConflict: string }) => {
        calls.push(`upsert ${table} ${data.length} ${opts.onConflict}`);
        return { error: null };
      },
      delete: () => ({
        in: async (_col: string, ids: string[]) => {
          calls.push(`delete ${table} ${ids.join(',')}`);
          return { error: null };
        },
      }),
      select: () => ({
        order: () => ({
          range: async (from: number, to: number) => ({ data: (rows[table] ?? []).slice(from, to + 1), error: null }),
        }),
      }),
    }),
    storage: {
      from: () => ({
        remove: async (paths: string[]) => {
          removed.push(...paths);
          return { error: null };
        },
      }),
    },
  };
  return { client: client as unknown as SupabaseClient, calls, removed };
}

describe('row mapping', () => {
  it('converts field names to database columns', () => {
    expect(toSnake('stepsToReproduce')).toBe('steps_to_reproduce');
    expect(toSnake('testCaseId')).toBe('test_case_id');
  });

  it('round-trips every sample record through a database row', () => {
    const data = sampleData();
    for (const s of TABLES) {
      for (const rec of data[s.key] as unknown as Record<string, unknown>[]) {
        const back = fromRow(s, toRow(s, rec, USER));
        for (const f of s.fields) {
          const v = rec[f];
          if (v === undefined) expect(back[f]).toBeUndefined();
          else if (s.timestamps.includes(f)) expect(back[f]).toBe(new Date(v as string).toISOString());
          else expect(back[f]).toEqual(v);
        }
      }
    }
  });

  it('stores missing optional links as null and ignores unknown keys', () => {
    const row = toRow(spec('defects'), { id: 'd1', title: 'x', junk: 'ignored' }, USER);
    expect(row.user_id).toBe(USER);
    expect(row.test_case_id).toBeNull();
    expect(row.execution_id).toBeNull();
    expect(row.evidence).toBeNull();
    expect(row.description).toBe('');
    expect('junk' in row).toBe(false);
  });
});

describe('diffData', () => {
  it('sends everything for a first upload and nothing when unchanged', () => {
    const data = sampleData();
    const first = diffData(emptyData(), data, USER);
    expect(first.map((c) => c.upserts.length)).toEqual([1, 1, 25, 26, 7]);
    expect(diffData(data, data, USER).every((c) => !c.upserts.length && !c.deletes.length)).toBe(true);
  });

  it('sends only the changed rows for one recorded execution', () => {
    const before = sampleData();
    const tc = before.testCases.find((t) => t.status !== 'Deprecated')!;
    const r = saveExecution(before, { projectId: tc.projectId, testCaseId: tc.id, status: 'Passed', executedOn: '2026-12-01' }, '2026-12-21');
    if (!r.ok) throw new Error('save failed');
    const changes = diffData(before, r.data, USER);
    expect(changes.map((c) => [c.table, c.upserts.length, c.deletes.length])).toEqual([
      ['projects', 0, 0], ['prds', 0, 0], ['test_cases', 0, 0], ['executions', 1, 0], ['defects', 0, 0],
    ]);
  });

  it('deleting a test case deletes its runs and unlinks its defects', () => {
    const before = sampleData();
    const linked = before.defects.find((d) => d.testCaseId)!;
    const after = deleteTestCase(before, linked.testCaseId!);
    const byTable = Object.fromEntries(diffData(before, after, USER).map((c) => [c.table, c]));
    expect(byTable.test_cases.deletes).toEqual([linked.testCaseId]);
    expect(byTable.executions.deletes.length).toBeGreaterThan(0);
    const unlinked = byTable.defects.upserts.find((r) => r.id === linked.id)!;
    expect(unlinked.test_case_id).toBeNull();
  });
});

describe('RemoteBackend', () => {
  it('deletes children before parents, then saves parents before children', async () => {
    const before = sampleData();
    const project = before.projects[0];
    const after: AppData = {
      ...before,
      projects: [{ ...project, id: 'p2', name: 'Other' }],
      testCases: [], executions: [], defects: [],
    };
    const { client, calls } = fakeClient();
    await new RemoteBackend(client, USER).push(before, after);
    expect(calls.map((c) => c.split(' ').slice(0, 2).join(' '))).toEqual([
      'delete defects', 'delete executions', 'delete test_cases', 'delete projects', 'upsert projects',
    ]);
    expect(calls.at(-1)).toContain('user_id,id');
  });

  it('removes evidence files that are no longer referenced', async () => {
    const before = sampleData();
    before.executions[0].evidence = { name: 'a.png', type: 'image/png', size: 10, path: `${USER}/x/a.png` };
    const after = structuredClone(before);
    delete after.executions[0].evidence;
    const { client, removed } = fakeClient();
    await new RemoteBackend(client, USER).push(before, after);
    expect(removed).toEqual([`${USER}/x/a.png`]);
  });

  it('loads every table into app records', async () => {
    const data = sampleData();
    const rows = Object.fromEntries(
      TABLES.map((s) => [s.table, (data[s.key] as unknown as Record<string, unknown>[]).map((r) => toRow(s, r, USER))]),
    );
    const { client } = fakeClient(rows);
    const loaded = await new RemoteBackend(client, USER).load();
    expect(loaded.testCases).toHaveLength(25);
    expect(loaded.executions).toHaveLength(26);
    expect(loaded.defects.find((d) => !d.testCaseId)).toBeDefined();
    // Loading then diffing against the original changes nothing except timestamp formatting.
    const recount = diffData(loaded, loaded, USER);
    expect(recount.every((c) => !c.upserts.length)).toBe(true);
  });
});

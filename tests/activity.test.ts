import { describe, expect, it } from 'vitest';
import { describeEntry, diffActivity, entryFromRow, formatDuration, stageTimeline } from '../src/domain/activity';
import { queryActivity } from '../src/ui/store';
import { moveToNextEnvironment, retestDefect, saveDefect, saveExecution, saveTestCase, deleteTestCase } from '../src/store/operations';
import { TODAY, caseInput, defectInput, execInput, ok, projectWithCase } from './fixtures';
import { emptyData } from '../src/domain/types';

const ids = () => { let n = 0; return () => String(++n); };
const AT = '2026-12-22T10:00:00.000Z';

describe('activity entries', () => {
  it('records created, updated (only changed fields) and deleted records', () => {
    const { data, projectId, caseId } = projectWithCase();
    const created = diffActivity(emptyData(), data, 'qa@x.com', AT, ids());
    expect(created.map((e) => [e.entity, e.action, e.label])).toEqual([['project', 'created', 'Demo'], ['testCase', 'created', 'TC-001']]);
    expect(created[1].projectId).toBe(projectId);

    const edited = ok(saveTestCase(data, { ...data.testCases[0], priority: 'Low' })).data;
    const [upd] = diffActivity(data, edited, 'qa@x.com', AT, ids());
    expect(upd).toMatchObject({ action: 'updated', label: 'TC-001', changes: { priority: ['High', 'Low'] } });
    expect(Object.keys(upd.changes)).toEqual(['priority']);
    expect(describeEntry(upd, edited)).toEqual({ title: 'Updated test case TC-001', details: ['Priority: High → Low'] });

    const gone = deleteTestCase(edited, caseId);
    const [del] = diffActivity(edited, gone, 'qa@x.com', AT, ids());
    expect(describeEntry(del, gone).title).toBe('Deleted test case TC-001');
    expect(diffActivity(gone, gone, 'x', AT, ids())).toEqual([]);
  });

  it('describes runs, defects, retest remarks and moves in plain words', () => {
    const { data, projectId, caseId } = projectWithCase();
    const failed = ok(saveExecution(data, execInput(caseId, { status: 'Failed', actualResult: 'Error', executedOn: TODAY }), TODAY));
    const run = diffActivity(data, failed.data, 'qa', AT, ids())[0];
    expect(describeEntry(run, failed.data).title).toBe('Recorded a run of TC-001: Failed in Dev');

    const bug = ok(saveDefect(failed.data, defectInput(projectId, { testCaseId: caseId, executionId: failed.id, status: 'Ready for Retest' })));
    expect(describeEntry(diffActivity(failed.data, bug.data, 'qa', AT, ids())[0], bug.data).title).toBe('Raised BUG-001 (Major) in Dev: Login fails');

    const retested = ok(retestDefect(bug.data, bug.id, { status: 'Passed', remark: 'Fixed in 1.0.2', tester: 'Ama', executedOn: TODAY }, TODAY)).data;
    const defectEntry = diffActivity(bug.data, retested, 'qa', AT, ids()).find((e) => e.entity === 'defect')!;
    const d = describeEntry(defectEntry, retested);
    expect(d.details).toContain('Remark by Ama (Retest passed in Dev): “Fixed in 1.0.2”');
    expect(d.details).toContain('Status: Ready for Retest → Closed');

    const moved = ok(moveToNextEnvironment(retested, projectId, { by: 'Kofi (dev)', confirmedBy: 'Ama', note: 'All good' })).data;
    const m = describeEntry(diffActivity(retested, moved, 'qa', AT, ids())[0], moved);
    expect(m.title).toBe('Moved Demo from Dev to UAT');
    expect(m.details).toEqual(['Moved by Kofi (dev)', 'Approved by Ama', 'Sign-off: All good']);
  });

  it('reads server rows written in snake_case', () => {
    const e = entryFromRow({ id: 7, at: '2026-12-22 10:00:00+00', actor: 'qa@x.com', project_id: 'p', entity: 'defect', record_id: 'd1', label: 'BUG-1', action: 'updated', changes: { environment_id: ['env-dev', 'env-uat'], ticket_url: ['', 'https://x.io/T-1'] } });
    expect(e).toMatchObject({ id: '7', at: '2026-12-22T10:00:00.000Z', projectId: 'p', recordId: 'd1', changes: { environmentId: ['env-dev', 'env-uat'], ticketUrl: ['', 'https://x.io/T-1'] } });
    expect(describeEntry(e, emptyData()).details).toEqual(['Environment: env-dev → env-uat', 'Ticket link: — → https://x.io/T-1']);
  });

  it('names a run whose test case was deleted with it', () => {
    const e = entryFromRow({ id: 9, at: AT, actor: '', project_id: 'p', entity: 'execution', record_id: 'x1', label: 't1', action: 'deleted', changes: { test_case_id: 't1', status: 'Passed', executed_on: '2026-12-01' } });
    expect(describeEntry(e, emptyData()).title).toBe('Deleted run a deleted test case (Passed on 2026-12-01)');
  });

  it('pages newest first by id, even when entries share a timestamp', () => {
    const list = [1, 2, 3, 4, 5].map((n) => ({ id: String(n), at: AT, actor: '', projectId: n % 2 ? 'a' : 'b', entity: 'project' as const, recordId: 'r', label: '', action: 'updated' as const, changes: {} }));
    expect(queryActivity(list, { limit: 2 }).map((e) => e.id)).toEqual(['5', '4']);
    expect(queryActivity(list, { beforeId: '4', limit: 2 }).map((e) => e.id)).toEqual(['3', '2']);
    expect(queryActivity(list, { projectId: 'a' }).map((e) => e.id)).toEqual(['5', '3', '1']);
  });
});

describe('time frames', () => {
  it('formats durations', () => {
    expect(formatDuration(30_000)).toBe('under a minute');
    expect(formatDuration(5 * 60_000)).toBe('5 min');
    expect(formatDuration((3 * 60 + 12) * 60_000)).toBe('3 h 12 min');
    expect(formatDuration((2 * 24 + 4) * 3_600_000)).toBe('2 days 4 h');
  });

  it('shows when each environment was entered and left, and who moved and approved it', () => {
    const { data, projectId, caseId } = projectWithCase();
    const p0 = { ...data, projects: data.projects.map((p) => ({ ...p, createdAt: '2026-12-01T09:00:00.000Z' })) };
    const passed = ok(saveExecution(p0, execInput(caseId, { executedOn: TODAY }), TODAY)).data;
    const moved = ok(moveToNextEnvironment(passed, projectId, { by: 'Kofi', confirmedBy: 'Ama', note: 'ok' }, new Date('2026-12-04T15:30:00Z'))).data;
    const t = stageTimeline(moved.projects[0], new Date('2026-12-05T15:30:00Z'));
    expect(t.map((x) => [x.name, x.state, x.enteredAt, x.leftAt, x.durationMs])).toEqual([
      ['Dev', 'done', '2026-12-01T09:00:00.000Z', '2026-12-04T15:30:00.000Z', Date.parse('2026-12-04T15:30:00Z') - Date.parse('2026-12-01T09:00:00Z')],
      ['UAT', 'current', '2026-12-04T15:30:00.000Z', undefined, 86_400_000],
      ['Production', 'todo', undefined, undefined, undefined],
    ]);
    expect(t[1]).toMatchObject({ movedBy: 'Kofi', approvedBy: 'Ama', note: 'ok' });
  });

  it('records a new test case with its id in the label', () => {
    const { data, projectId } = projectWithCase();
    const next = ok(saveTestCase(data, caseInput(projectId, { caseId: 'TC-NEW', scenario: 'Fresh one' }))).data;
    expect(describeEntry(diffActivity(data, next, 'x', AT, ids())[0], next).title).toBe('Created test case TC-NEW: Fresh one');
  });
});

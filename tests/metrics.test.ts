import { describe, expect, it } from 'vitest';
import { breakdownBy, latestExecutions, percent, summarise } from '../src/domain/metrics';
import { filterCases, filterDefectsForCases } from '../src/domain/filters';
import { emptyData } from '../src/domain/types';
import { sampleData } from '../src/data/sample';
import { saveTestCase, saveDefect } from '../src/store/operations';
import { addExec, caseInput, defectInput, ok, projectWithCase } from './fixtures';

describe('summarise', () => {
  it('handles an empty project without dividing by zero', () => {
    const s = summarise([], [], []);
    expect(s).toMatchObject({ total: 0, executed: 0, notExecuted: 0, progress: 0, passRate: 0, defects: 0 });
    expect(s.severity).toEqual({ Critical: 0, Major: 0, Minor: 0, Trivial: 0 });
  });

  it('counts unexecuted cases as Not Executed', () => {
    const { data } = projectWithCase();
    expect(summarise(data.testCases, data.executions, data.defects)).toMatchObject({ total: 1, notExecuted: 1, executed: 0, passRate: 0 });
  });

  it('uses only the latest execution per test case (retests replace earlier results)', () => {
    let { data, caseId } = projectWithCase();
    data = addExec(data, caseId, { status: 'Failed', executedOn: '2026-12-01' }).data;
    data = addExec(data, caseId, { status: 'Passed', executedOn: '2026-12-05' }).data;
    // An older run recorded later must not override the newer one.
    data = addExec(data, caseId, { status: 'Blocked', notes: 'env', executedOn: '2026-11-30' }).data;
    const s = summarise(data.testCases, data.executions, data.defects);
    expect(s).toMatchObject({ total: 1, executed: 1, passed: 1, failed: 0, blocked: 0, passRate: 100, progress: 100 });
  });

  it('breaks same-day ties by the time the run was recorded', () => {
    let { data, caseId } = projectWithCase();
    data = addExec(data, caseId, { status: 'Passed', executedOn: '2026-12-01' }).data;
    data = { ...data, executions: data.executions.map((e) => ({ ...e, recordedAt: '2026-12-01T09:00:00.000Z' })) };
    data = addExec(data, caseId, { status: 'Failed', executedOn: '2026-12-01' }).data;
    expect(latestExecutions(data.executions).get(caseId)?.status).toBe('Failed');
  });

  it('excludes deprecated cases from scope', () => {
    let { data, projectId } = projectWithCase();
    data = ok(saveTestCase(data, caseInput(projectId, { caseId: 'TC-002', status: 'Deprecated' }))).data;
    expect(summarise(data.testCases, data.executions, data.defects)).toMatchObject({ total: 1, deprecated: 1 });
  });

  it('computes the sample project figures exactly', () => {
    const d = sampleData();
    const s = summarise(d.testCases, d.executions, d.defects);
    expect(s).toMatchObject({
      total: 24, deprecated: 1, executed: 22, passed: 15, failed: 5, blocked: 2, notExecuted: 2,
      progress: 91.7, passRate: 68.2, defects: 7, openDefects: 6,
      severity: { Critical: 2, Major: 4, Minor: 0, Trivial: 1 },
    });
    expect(s.passed + s.failed + s.blocked + s.notExecuted).toBe(s.total);
  });

  it('rounds percentages to one decimal place', () => {
    expect(percent(1, 3)).toBe(33.3);
    expect(percent(2, 3)).toBe(66.7);
    expect(percent(5, 0)).toBe(0);
  });
});

describe('breakdownBy module', () => {
  it('sums to the overall summary', () => {
    const d = sampleData();
    const rows = breakdownBy(d.testCases, d.executions, (t) => t.module);
    const s = summarise(d.testCases, d.executions, d.defects);
    expect(rows.reduce((n, r) => n + r.total, 0)).toBe(s.total);
    expect(rows.reduce((n, r) => n + r.failed, 0)).toBe(s.failed);
    expect(rows.find((r) => r.key === 'Checkout')).toMatchObject({ total: 5, passed: 2, failed: 2, notExecuted: 1, passRate: 50 });
  });
});

describe('filters', () => {
  const d = sampleData();

  it('filters by module, priority, type and execution status', () => {
    expect(filterCases(d.testCases, d.executions, { module: 'Checkout' })).toHaveLength(5);
    expect(filterCases(d.testCases, d.executions, { type: 'API' }).map((t) => t.caseId)).toEqual(['TC-PAY-001', 'TC-PAY-002', 'TC-PAY-004']);
    const failed = filterCases(d.testCases, d.executions, { runStatus: 'Failed' }).map((t) => t.caseId).sort();
    expect(failed).toEqual(['TC-AUTH-003', 'TC-CHK-001', 'TC-CHK-003', 'TC-PAY-002', 'TC-SRCH-003']);
    expect(filterCases(d.testCases, d.executions, { priority: 'Critical', module: 'Payments API' })).toHaveLength(2);
  });

  it('scopes defects to the filtered cases', () => {
    const cases = filterCases(d.testCases, d.executions, { module: 'User Profile' });
    // BUG-007 is unlinked but raised against User Profile, so a module-only filter includes it.
    expect(filterDefectsForCases(d.defects, cases, { module: 'User Profile' }).map((x) => x.bugId)).toEqual(['BUG-007']);
    const crit = filterCases(d.testCases, d.executions, { priority: 'Critical' });
    expect(filterDefectsForCases(d.defects, crit, { priority: 'Critical' }).map((x) => x.bugId).sort()).toEqual(['BUG-004']);
  });

  it('returns every defect when no filter is active', () => {
    let { data, projectId } = projectWithCase();
    data = ok(saveDefect(data, defectInput(projectId))).data;
    expect(filterDefectsForCases(data.defects, data.testCases, {})).toHaveLength(1);
    expect(filterCases(emptyData().testCases, [], { module: 'x' })).toEqual([]);
  });
});

describe('exact ties between runs', () => {
  it('treats the run recorded last as the latest when date and timestamp are identical', async () => {
    const { latestExecutions, executionHistory } = await import('../src/domain/metrics');
    const base = { projectId: 'p', testCaseId: 't', actualResult: '', notes: '', tester: '', executedOn: '2026-12-01', environmentId: 'env-dev', recordedAt: '2026-12-01T10:00:00.000Z', updatedAt: '2026-12-01T10:00:00.000Z' };
    const runs = [{ ...base, id: 'a', status: 'Failed' as const }, { ...base, id: 'b', status: 'Passed' as const }];
    expect(latestExecutions(runs).get('t')!.id).toBe('b');
    expect(executionHistory('t', runs).map((r) => r.id)).toEqual(['b', 'a']);
  });
});

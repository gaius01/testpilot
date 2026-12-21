import { describe, expect, it } from 'vitest';
import { sampleData } from '../src/data/sample';
import { normaliseId, validateDefect, validateExecution, validateTestCase } from '../src/domain/validation';

describe('sample project', () => {
  const d = sampleData();

  it('contains realistic volumes', () => {
    expect(d.projects).toHaveLength(1);
    expect(d.testCases.length).toBeGreaterThanOrEqual(20);
    expect(d.executions.length).toBeGreaterThanOrEqual(20);
    expect(d.defects.length).toBeGreaterThanOrEqual(5);
  });

  it('every record passes the same validation as user input', () => {
    for (const tc of d.testCases) expect(validateTestCase(tc, d.testCases), tc.caseId).toEqual({});
    for (const ex of d.executions) expect(validateExecution(ex, '2026-12-31'), ex.id).toEqual({});
    for (const df of d.defects) expect(validateDefect(df, d.defects), df.bugId).toEqual({});
  });

  it('has unique IDs and consistent links', () => {
    expect(new Set(d.testCases.map((t) => normaliseId(t.caseId))).size).toBe(d.testCases.length);
    expect(new Set(d.defects.map((x) => normaliseId(x.bugId))).size).toBe(d.defects.length);
    const caseIds = new Set(d.testCases.map((t) => t.id));
    for (const ex of d.executions) expect(caseIds.has(ex.testCaseId)).toBe(true);
    for (const df of d.defects.filter((x) => x.executionId)) {
      const ex = d.executions.find((e) => e.id === df.executionId)!;
      expect(ex.status).toBe('Failed');
      expect(ex.testCaseId).toBe(df.testCaseId);
    }
  });

  it('returns an independent copy each time', () => {
    const a = sampleData();
    a.testCases[0].scenario = 'changed';
    expect(sampleData().testCases[0].scenario).not.toBe('changed');
  });
});

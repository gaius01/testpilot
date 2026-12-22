import { describe, expect, it } from 'vitest';
import { isValidIsoDate, normaliseId, validateDefect, validateExecution, validateProject, validateTestCase, MAX_EVIDENCE_BYTES } from '../src/domain/validation';
import type { TestCase } from '../src/domain/types';
import { caseInput, defectInput, execInput } from './fixtures';

describe('validateTestCase', () => {
  it('accepts a complete test case', () => {
    expect(validateTestCase(caseInput('p1'), [])).toEqual({});
  });

  it('reports every missing required field', () => {
    const errors = validateTestCase({ projectId: 'p1', priority: 'High', type: 'API', status: 'Ready' }, []);
    expect(Object.keys(errors).sort()).toEqual(['caseId', 'expectedResult', 'feature', 'module', 'scenario', 'steps']);
  });

  it('treats whitespace-only values as missing', () => {
    expect(validateTestCase(caseInput('p1', { scenario: '   ' }), []).scenario).toMatch(/required/);
  });

  it('rejects invalid enum values', () => {
    const errors = validateTestCase(caseInput('p1', { priority: 'Urgent' as never, type: 'Load' as never, status: 'Done' as never }), []);
    expect(errors).toMatchObject({ priority: expect.any(String), type: expect.any(String), status: expect.any(String) });
  });

  it('rejects malformed IDs', () => {
    expect(validateTestCase(caseInput('p1', { caseId: 'TC 001' }), []).caseId).toBeDefined();
    expect(validateTestCase(caseInput('p1', { caseId: '#1' }), []).caseId).toBeDefined();
  });

  it('rejects duplicate IDs within a project, ignoring case and whitespace', () => {
    const existing = { ...caseInput('p1'), id: 'a' } as TestCase;
    expect(validateTestCase(caseInput('p1', { caseId: ' tc-001 ' }), [existing]).caseId).toMatch(/already exists/);
  });

  it('allows the same ID in a different project and when editing the same case', () => {
    const existing = { ...caseInput('p1'), id: 'a' } as TestCase;
    expect(validateTestCase(caseInput('p2'), [existing])).toEqual({});
    expect(validateTestCase({ ...caseInput('p1'), id: 'a' }, [existing])).toEqual({});
  });
});

describe('validateExecution', () => {
  it('accepts a passed execution', () => {
    expect(validateExecution(execInput('t1'), '2026-12-21')).toEqual({});
  });

  it.each(['Passed', 'Failed', 'Blocked'])('allows status %s', (status) => {
    expect(validateExecution(execInput('t1', { status: status as never, notes: 'n' }), '2026-12-21').status).toBeUndefined();
  });

  it.each(['Not Executed', 'Skipped', 'passed', '', undefined])('rejects invalid status %s', (status) => {
    expect(validateExecution(execInput('t1', { status: status as never }), '2026-12-21').status).toMatch(/Passed, Failed or Blocked/);
  });

  it('requires an actual result for failed and blocked runs', () => {
    expect(validateExecution(execInput('t1', { status: 'Failed', actualResult: '' }), '2026-12-21').actualResult).toBeDefined();
    expect(validateExecution(execInput('t1', { status: 'Blocked', actualResult: '', notes: 'env down' }), '2026-12-21').actualResult).toBeDefined();
  });

  it('requires notes explaining a blocked test', () => {
    expect(validateExecution(execInput('t1', { status: 'Blocked', notes: ' ' }), '2026-12-21').notes).toBeDefined();
  });

  it('validates the execution date', () => {
    expect(validateExecution(execInput('t1', { executedOn: '' }), '2026-12-21').executedOn).toMatch(/required/);
    expect(validateExecution(execInput('t1', { executedOn: '2026-02-30' }), '2026-12-21').executedOn).toMatch(/valid date/);
    expect(validateExecution(execInput('t1', { executedOn: '2026-12-22' }), '2026-12-21').executedOn).toMatch(/future/);
  });

  it('rejects oversized evidence', () => {
    const evidence = { name: 'big.png', type: 'image/png', size: MAX_EVIDENCE_BYTES + 1, dataUrl: '' };
    expect(validateExecution(execInput('t1', { evidence }), '2026-12-21').evidence).toBeDefined();
  });
});

describe('validateDefect', () => {
  it('accepts a complete defect', () => {
    expect(validateDefect(defectInput('p1'), [])).toEqual({});
  });

  it('requires the core defect fields', () => {
    const errors = validateDefect({ projectId: 'p1', severity: 'Major', priority: 'High', status: 'New' }, []);
    expect(Object.keys(errors).sort()).toEqual(['actualResult', 'bugId', 'environment', 'expectedResult', 'module', 'stepsToReproduce', 'title']);
  });

  it('rejects duplicate bug IDs in a project and invalid enums', () => {
    const existing = { ...defectInput('p1'), id: 'x' } as never;
    const errors = validateDefect(defectInput('p1', { bugId: 'bug-001', severity: 'Huge' as never, status: 'Done' as never }), [existing]);
    expect(errors).toMatchObject({ bugId: expect.stringMatching(/already exists/), severity: expect.any(String), status: expect.any(String) });
  });
});

describe('helpers', () => {
  it('validateProject requires a unique name', () => {
    expect(validateProject({ name: '' }).name).toBeDefined();
    expect(validateProject({ name: 'X', qaEngineer: '  ' }).qaEngineer).toBe('QA engineer is required');
    expect(validateProject({ name: 'demo ', qaEngineer: 'QA' }, [{ id: '1', name: 'Demo', qaEngineer: 'QA', description: '', modules: [], environments: [], currentEnvId: '', stageHistory: [], createdAt: '' }]).name).toMatch(/already exists/);
  });

  it('normaliseId and isValidIsoDate', () => {
    expect(normaliseId(' tc-01 ')).toBe('TC-01');
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2023-02-29')).toBe(false);
    expect(isValidIsoDate('21/12/2026')).toBe(false);
  });
});

describe('ticket links', () => {
  it('accepts http(s) links only and labels common trackers', async () => {
    const { validateLink, safeLink } = await import('../src/domain/validation');
    const { ticketLabel } = await import('../src/domain/tickets');
    expect(validateLink('')).toBeUndefined();
    expect(validateLink('https://acme.atlassian.net/browse/APP-12')).toBeUndefined();
    expect(validateLink('javascript:alert(1)')).toMatch(/https/);
    expect(validateLink('jira/APP-12')).toMatch(/https/);
    expect(safeLink('javascript:alert(1)')).toBeUndefined();
    expect(ticketLabel('https://acme.atlassian.net/browse/APP-12')).toBe('APP-12');
    expect(ticketLabel('https://github.com/acme/app/issues/42')).toBe('#42');
    expect(ticketLabel('https://trello.com/c/AbCd1234/17-login-bug')).toBe('trello.com');
  });
});

import { describe, expect, it } from 'vitest';
import {
  addModule, defectDraftFromExecution, deleteExecution, deleteProject, deleteTestCase, moduleList,
  saveDefect, saveExecution, saveProject, saveTestCase,
} from '../src/store/operations';
import { emptyData } from '../src/domain/types';
import { suggestBugId, suggestCaseId } from '../src/domain/ids';
import { TODAY, addExec, caseInput, defectInput, execInput, ok, projectWithCase } from './fixtures';

describe('projects', () => {
  it('creates a project and trims input', () => {
    const r = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: '  Release 1 ', description: ' x ', modules: ['A', ' A ', ''] }));
    expect(r.data.projects[0]).toMatchObject({ name: 'Release 1', description: 'x', modules: ['A'] });
  });

  it('rejects an empty or duplicate name', () => {
    expect(saveProject(emptyData(), { qaEngineer: 'QA', name: ' ' }).ok).toBe(false);
    const { data } = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'A' }));
    expect(saveProject(data, { qaEngineer: 'QA', name: 'a' }).ok).toBe(false);
  });

  it('adds modules without duplicates and lists modules used by cases', () => {
    const { data, projectId } = projectWithCase({ module: 'Checkout' });
    expect(moduleList(data, projectId)).toEqual(['Checkout']);
    const d2 = ok(addModule(data, projectId, 'Search')).data;
    expect(moduleList(d2, projectId)).toEqual(['Checkout', 'Search']);
    expect(addModule(d2, projectId, 'checkout').ok).toBe(false);
  });

  it('deleting a project removes all of its records', () => {
    let { data, projectId, caseId } = projectWithCase();
    data = addExec(data, caseId).data;
    data = ok(saveDefect(data, defectInput(projectId, { testCaseId: caseId }))).data;
    expect(deleteProject(data, projectId)).toEqual(emptyData());
  });
});

describe('test cases', () => {
  it('rejects duplicate IDs in the same project', () => {
    const { data, projectId } = projectWithCase();
    const r = saveTestCase(data, caseInput(projectId, { caseId: 'tc-001' }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.caseId).toMatch(/already exists/);
  });

  it('requires an existing project', () => {
    expect(saveTestCase(emptyData(), caseInput('missing')).ok).toBe(false);
  });

  it('edits a case in place and keeps its id and createdAt', () => {
    const { data, caseId } = projectWithCase();
    const before = data.testCases[0];
    const r = ok(saveTestCase(data, { ...before, scenario: 'Updated' }));
    expect(r.data.testCases).toHaveLength(1);
    expect(r.data.testCases[0]).toMatchObject({ id: caseId, scenario: 'Updated', createdAt: before.createdAt });
  });

  it('deleting a case removes its executions and unlinks defects', () => {
    let { data, projectId, caseId } = projectWithCase();
    const ex = addExec(data, caseId, { status: 'Failed' });
    data = ok(saveDefect(ex.data, defectInput(projectId, { testCaseId: caseId, executionId: ex.id }))).data;
    data = deleteTestCase(data, caseId);
    expect(data.executions).toHaveLength(0);
    expect(data.defects[0].testCaseId).toBeUndefined();
    expect(data.defects[0].executionId).toBeUndefined();
  });

  it('suggests the next sequential IDs', () => {
    expect(suggestCaseId('User Login', ['TC-USERLOGIN-001', 'TC-USERLOGIN-009', 'TC-OTHER-050'])).toBe('TC-USERLOGIN-010');
    expect(suggestBugId([])).toBe('BUG-001');
    expect(suggestBugId(['BUG-002', 'bug-011'])).toBe('BUG-012');
  });
});

describe('executions', () => {
  it('records results without changing the test case definition', () => {
    const { data, caseId } = projectWithCase();
    const before = structuredClone(data.testCases);
    const r = addExec(data, caseId, { status: 'Failed', actualResult: 'Error 500' });
    expect(r.data.testCases).toEqual(before);
    expect(r.data.executions[0]).toMatchObject({ testCaseId: caseId, projectId: data.projects[0].id, status: 'Failed' });
  });

  it('keeps history: each run is a separate record', () => {
    let { data, caseId } = projectWithCase();
    data = addExec(data, caseId, { status: 'Failed' }).data;
    data = addExec(data, caseId, { status: 'Passed', executedOn: '2026-12-02' }).data;
    expect(data.executions.map((e) => e.status)).toEqual(['Failed', 'Passed']);
  });

  it('updates an existing run and keeps the original recordedAt', () => {
    let { data, caseId } = projectWithCase();
    const first = addExec(data, caseId, { status: 'Failed' });
    const original = first.data.executions[0];
    data = ok(saveExecution(first.data, { ...original, actualResult: 'Corrected' }, TODAY)).data;
    expect(data.executions).toHaveLength(1);
    expect(data.executions[0]).toMatchObject({ actualResult: 'Corrected', recordedAt: original.recordedAt });
  });

  it('rejects invalid statuses, unknown cases and deprecated cases', () => {
    const { data, caseId, projectId } = projectWithCase();
    expect(saveExecution(data, execInput(caseId, { status: 'Skipped' as never }), TODAY).ok).toBe(false);
    expect(saveExecution(data, execInput('nope'), TODAY).ok).toBe(false);
    const dep = ok(saveTestCase(data, caseInput(projectId, { caseId: 'TC-009', status: 'Deprecated' })));
    expect(saveExecution(dep.data, execInput(dep.id), TODAY).ok).toBe(false);
  });

  it('deleting a run unlinks it from defects', () => {
    let { data, projectId, caseId } = projectWithCase();
    const ex = addExec(data, caseId, { status: 'Failed' });
    data = ok(saveDefect(ex.data, defectInput(projectId, { testCaseId: caseId, executionId: ex.id }))).data;
    data = deleteExecution(data, ex.id);
    expect(data.defects[0]).toMatchObject({ testCaseId: caseId });
    expect(data.defects[0].executionId).toBeUndefined();
  });
});

describe('defects', () => {
  it('links a defect to a failed execution of its test case', () => {
    const { data, projectId, caseId } = projectWithCase();
    const ex = addExec(data, caseId, { status: 'Failed', actualResult: 'Crash' });
    const r = ok(saveDefect(ex.data, defectInput(projectId, { testCaseId: caseId, executionId: ex.id })));
    expect(r.data.defects[0]).toMatchObject({ testCaseId: caseId, executionId: ex.id });
  });

  it('refuses to link a passed execution or a case from another project', () => {
    const { data, projectId, caseId } = projectWithCase();
    const ex = addExec(data, caseId, { status: 'Passed' });
    expect(saveDefect(ex.data, defectInput(projectId, { testCaseId: caseId, executionId: ex.id })).ok).toBe(false);
    const other = ok(saveProject(ex.data, { qaEngineer: 'QA', name: 'Other' }));
    const r = saveDefect(other.data, defectInput(other.id, { testCaseId: caseId }));
    expect(r.ok).toBe(false);
  });

  it('allows unlinked defects (e.g. exploratory findings)', () => {
    const { data, projectId } = projectWithCase();
    expect(saveDefect(data, defectInput(projectId, { testCaseId: '' })).ok).toBe(true);
  });

  it('rejects duplicate bug IDs in a project', () => {
    const { data, projectId } = projectWithCase();
    const d = ok(saveDefect(data, defectInput(projectId))).data;
    expect(saveDefect(d, defectInput(projectId, { bugId: 'bug-001' })).ok).toBe(false);
  });

  it('prefills a draft from a failed execution', () => {
    const { data, caseId } = projectWithCase({ priority: 'Critical' });
    const ex = addExec(data, caseId, { status: 'Failed', actualResult: 'Crash', notes: 'Twice' });
    const draft = defectDraftFromExecution(ex.data.testCases[0], ex.data.executions[0]);
    expect(draft).toMatchObject({
      testCaseId: caseId, executionId: ex.id, module: 'Login', stepsToReproduce: '1. Open login\n2. Submit',
      expectedResult: 'Dashboard shown', actualResult: 'Crash', severity: 'Critical', status: 'New',
    });
  });
});

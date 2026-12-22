import { saveExecution, saveProject, saveTestCase, type OpResult } from '../src/store/operations';
import { emptyData, type AppData, type Defect, type Execution, type TestCase } from '../src/domain/types';

export const TODAY = '2026-12-21';

export function ok(r: OpResult): { data: AppData; id: string } {
  if (!r.ok) throw new Error(`Expected success, got ${JSON.stringify(r.errors)}`);
  return r;
}

export function caseInput(projectId: string, over: Partial<TestCase> = {}): Partial<TestCase> {
  return {
    projectId,
    caseId: 'TC-001',
    module: 'Login',
    feature: 'Sign in',
    scenario: 'Valid credentials',
    preconditions: 'User exists',
    steps: '1. Open login\n2. Submit',
    testData: 'user@example.com',
    expectedResult: 'Dashboard shown',
    priority: 'High',
    type: 'Functional',
    status: 'Ready',
    ...over,
  };
}

export function execInput(testCaseId: string, over: Partial<Execution> = {}): Partial<Execution> {
  return { testCaseId, status: 'Passed', actualResult: 'As expected', notes: '', tester: 'QA', executedOn: '2026-12-01', ...over };
}

export function defectInput(projectId: string, over: Partial<Defect> = {}): Partial<Defect> {
  return {
    projectId,
    bugId: 'BUG-001',
    title: 'Login fails',
    description: 'desc',
    module: 'Login',
    preconditions: '',
    stepsToReproduce: '1. Do it',
    expectedResult: 'Works',
    actualResult: 'Broken',
    severity: 'Major',
    priority: 'High',
    environment: 'STAGING',
    status: 'New',
    ...over,
  };
}

/** A project with one test case. */
export function projectWithCase(caseOver: Partial<TestCase> = {}) {
  const p = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'Demo', description: 'd' }));
  const c = ok(saveTestCase(p.data, caseInput(p.id, caseOver)));
  return { data: c.data, projectId: p.id, caseId: c.id };
}

export function addExec(data: AppData, testCaseId: string, over: Partial<Execution> = {}) {
  return ok(saveExecution(data, execInput(testCaseId, over), TODAY));
}

// Core domain model for TestPilot.
// Enumerations are declared as readonly tuples so they can be used both as
// TypeScript union types and as runtime allow-lists for validation.

export const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const TEST_TYPES = [
  'Functional',
  'Regression',
  'Smoke',
  'Integration',
  'Negative',
  'API',
  'UI',
] as const;
export type TestType = (typeof TEST_TYPES)[number];

/** Lifecycle status of the test case design itself (not its execution result). */
export const CASE_STATUSES = ['Draft', 'Ready', 'Deprecated'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

/** The only statuses an execution can be recorded with. */
export const EXECUTION_STATUSES = ['Passed', 'Failed', 'Blocked'] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

/** Derived status used for reporting: an execution status, or never executed. */
export const NOT_EXECUTED = 'Not Executed' as const;
export type RunStatus = ExecutionStatus | typeof NOT_EXECUTED;
export const RUN_STATUSES: readonly RunStatus[] = [...EXECUTION_STATUSES, NOT_EXECUTED];

export const SEVERITIES = ['Critical', 'Major', 'Minor', 'Trivial'] as const;
export type Severity = (typeof SEVERITIES)[number];

export const DEFECT_STATUSES = [
  'New',
  'Open',
  'In Progress',
  'Fixed',
  'Ready for Retest',
  'Closed',
  'Reopened',
  'Rejected',
] as const;
export type DefectStatus = (typeof DEFECT_STATUSES)[number];

/** Defect statuses that still need attention (everything except Closed / Rejected). */
export const OPEN_DEFECT_STATUSES: readonly DefectStatus[] = DEFECT_STATUSES.filter(
  (s) => s !== 'Closed' && s !== 'Rejected',
);

export interface Attachment {
  name: string;
  type: string;
  size: number;
  /** Base64 data URL: demo mode keeps evidence in browser storage. */
  dataUrl?: string;
  /** Path in the private Supabase "evidence" bucket: signed-in mode. */
  path?: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  /** Modules/features the project's test cases are organised under. */
  modules: string[];
  createdAt: string;
}

export interface TestCase {
  id: string;
  projectId: string;
  /** Human-facing identifier, e.g. TC-LOGIN-001. Unique within a project. */
  caseId: string;
  module: string;
  feature: string;
  scenario: string;
  preconditions: string;
  steps: string;
  testData: string;
  expectedResult: string;
  priority: Priority;
  type: TestType;
  status: CaseStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Execution {
  id: string;
  projectId: string;
  testCaseId: string;
  status: ExecutionStatus;
  actualResult: string;
  notes: string;
  tester: string;
  /** ISO date (yyyy-mm-dd) the test was executed. */
  executedOn: string;
  /** Timestamp the record was created; orders runs made on the same day. */
  recordedAt: string;
  updatedAt: string;
  evidence?: Attachment;
}

export interface Defect {
  id: string;
  projectId: string;
  bugId: string;
  title: string;
  description: string;
  module: string;
  preconditions: string;
  stepsToReproduce: string;
  expectedResult: string;
  actualResult: string;
  severity: Severity;
  priority: Priority;
  environment: string;
  status: DefectStatus;
  evidence?: Attachment;
  /** Internal id of the linked test case, if any. */
  testCaseId?: string;
  /** Internal id of the failed execution that raised this defect, if any. */
  executionId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AppData {
  version: 1;
  projects: Project[];
  testCases: TestCase[];
  executions: Execution[];
  defects: Defect[];
}

export const emptyData = (): AppData => ({
  version: 1,
  projects: [],
  testCases: [],
  executions: [],
  defects: [],
});

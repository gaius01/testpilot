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

/** A test environment (stage) a project moves through, e.g. Dev → UAT → Production. */
export interface Environment {
  id: string;
  name: string;
}

/** One move of the whole project to the next environment. */
export interface StageMove {
  from: string;
  to: string;
  /** ISO timestamp of the move. */
  at: string;
  /** The developer who deployed and moved it. */
  by: string;
  /** The QA engineer who approved the move. */
  confirmedBy?: string;
  /** Sign-off summary, e.g. "All 24 cases passed in Dev; BUG-003 fixed and retested". */
  note: string;
}

export const DEFAULT_ENVIRONMENTS: readonly Environment[] = [
  { id: 'env-dev', name: 'Dev' },
  { id: 'env-uat', name: 'UAT' },
  { id: 'env-prod', name: 'Production' },
];

/** A named, dated comment: whoever writes it puts their name to it. */
export interface Remark {
  text: string;
  by: string;
  /** ISO timestamp. */
  at: string;
  /** What prompted it, e.g. "Retest passed in UAT". */
  context?: string;
}

export interface Project {
  id: string;
  name: string;
  description: string;
  /** QA engineer responsible for the project; shown on every report. */
  qaEngineer: string;
  /** Modules/features the project's test cases are organised under. */
  modules: string[];
  /** Ordered stages; the last one is the final (production) stage. */
  environments: Environment[];
  /** The environment testing is currently happening in. */
  currentEnvId: string;
  /** Moves between environments, oldest first. */
  stageHistory: StageMove[];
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
  /** PRD the case was written from or generated for, if any. */
  prdId?: string;
  createdAt: string;
  updatedAt: string;
}

/** A product requirements document kept with a project: the scope test cases are written for. */
export interface Prd {
  id: string;
  projectId: string;
  title: string;
  /** Link to the matching ticket or page in Jira, Trello, Confluence, Notion… (optional). */
  ticketUrl: string;
  /** The requirements text. */
  content: string;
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
  /** Environment (stage) the run was made in. */
  environmentId: string;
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
  /** Free-text build / device details, e.g. "build 2.4.1, Chrome 131". */
  environment: string;
  /** Environment (stage) the defect was found in. */
  environmentId: string;
  status: DefectStatus;
  /** Link to the matching ticket in Jira, Trello, Linear, GitHub… (optional). */
  ticketUrl: string;
  /** Named remarks, oldest first. Required when a retest closes or reopens the defect. */
  remarks: Remark[];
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
  prds: Prd[];
}

export const emptyData = (): AppData => ({
  version: 1,
  projects: [],
  testCases: [],
  executions: [],
  defects: [],
  prds: [],
});

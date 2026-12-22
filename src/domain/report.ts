// One report model shared by the Reports page, the Excel exports and the HTML report,
// so every output is computed from exactly the same numbers.
import { resultsEnvId } from './environments';
import { breakdownBy, compareExecutionsDesc, latestExecutions, summarise, type ExecutionSummary, type GroupRow } from './metrics';
import { NOT_EXECUTED, type AppData, type Defect, type Environment, type Execution, type Project, type RunStatus, type TestCase } from './types';

export interface CaseResultRow {
  testCase: TestCase;
  status: RunStatus;
  latest?: Execution;
  runCount: number;
  defects: Defect[];
}

export interface HistoryRow {
  execution: Execution;
  testCase?: TestCase;
}

export interface ReportModel {
  project: Project;
  /** The environment the results come from. */
  environment: Environment;
  generatedAt: string;
  summary: ExecutionSummary;
  /** In-scope (non-Deprecated) cases with their latest result, in Test Case ID order. */
  results: CaseResultRow[];
  byModule: GroupRow[];
  /** All runs, newest first. */
  history: HistoryRow[];
  defects: Defect[];
  /** All cases in the project including Deprecated ones. */
  allCases: TestCase[];
}

const byCaseId = (a: TestCase, b: TestCase) => a.caseId.localeCompare(b.caseId, undefined, { numeric: true });

/**
 * A project's cases plus the runs and defects of one environment: by default the one
 * the project is being tested in now. Pass 'all' for every environment.
 */
export function projectSlice(data: AppData, projectId: string, envId?: string | 'all') {
  const project = data.projects.find((p) => p.id === projectId);
  const env = envId ?? (project ? resultsEnvId(project) : undefined);
  const inEnv = (x: { environmentId: string }) => env === 'all' || x.environmentId === env;
  return {
    cases: data.testCases.filter((t) => t.projectId === projectId),
    executions: data.executions.filter((e) => e.projectId === projectId && inEnv(e)),
    defects: data.defects.filter((d) => d.projectId === projectId && inEnv(d)),
  };
}

export function buildReport(data: AppData, projectId: string, now: Date = new Date(), envId?: string): ReportModel {
  const project = data.projects.find((p) => p.id === projectId);
  if (!project) throw new Error('Project not found');
  const environment = project.environments.find((e) => e.id === (envId ?? resultsEnvId(project))) ?? project.environments[0];
  const { cases, executions, defects } = projectSlice(data, projectId, environment.id);
  const latest = latestExecutions(executions);
  const runCounts = new Map<string, number>();
  for (const e of executions) runCounts.set(e.testCaseId, (runCounts.get(e.testCaseId) ?? 0) + 1);
  const caseById = new Map(cases.map((c) => [c.id, c]));

  const results = cases
    .filter((c) => c.status !== 'Deprecated')
    .sort(byCaseId)
    .map((tc) => ({
      testCase: tc,
      latest: latest.get(tc.id),
      status: latest.get(tc.id)?.status ?? NOT_EXECUTED,
      runCount: runCounts.get(tc.id) ?? 0,
      defects: defects.filter((d) => d.testCaseId === tc.id),
    }));

  return {
    project,
    environment,
    generatedAt: now.toISOString(),
    summary: summarise(cases, executions, defects),
    results,
    byModule: breakdownBy(cases, executions, (tc) => tc.module),
    history: [...executions].sort(compareExecutionsDesc).map((execution) => ({ execution, testCase: caseById.get(execution.testCaseId) })),
    defects: [...defects].sort((a, b) => a.bugId.localeCompare(b.bugId, undefined, { numeric: true })),
    allCases: [...cases].sort(byCaseId),
  };
}

/** Plain-text summary, handy for pasting into a status email or ticket. */
export function textSummary(r: ReportModel): string {
  const s = r.summary;
  const lines = [
    `Test Execution Summary – ${r.project.name}`,
    `Environment: ${r.environment.name}`,
    ...(r.project.qaEngineer ? [`QA engineer: ${r.project.qaEngineer}`] : []),
    `Generated: ${r.generatedAt.slice(0, 16).replace('T', ' ')} UTC`,
    '',
    `Test cases in scope: ${s.total}${s.deprecated ? ` (${s.deprecated} deprecated excluded)` : ''}`,
    `Executed: ${s.executed} (${s.progress}% progress)`,
    `  Passed: ${s.passed}`,
    `  Failed: ${s.failed}`,
    `  Blocked: ${s.blocked}`,
    `Not executed: ${s.notExecuted}`,
    `Pass rate (passed / executed): ${s.passRate}%`,
    '',
    `Defects raised: ${s.defects} (${s.openDefects} open)`,
    `  Severity – Critical: ${s.severity.Critical}, Major: ${s.severity.Major}, Minor: ${s.severity.Minor}, Trivial: ${s.severity.Trivial}`,
  ];
  const failing = r.results.filter((x) => x.status === 'Failed' || x.status === 'Blocked');
  if (failing.length) {
    lines.push('', 'Failed / blocked test cases:');
    for (const f of failing) {
      const bugs = f.defects.map((d) => d.bugId).join(', ');
      lines.push(`  ${f.testCase.caseId} [${f.status}] ${f.testCase.scenario}${bugs ? ` – ${bugs}` : ''}`);
    }
  }
  return lines.join('\n');
}

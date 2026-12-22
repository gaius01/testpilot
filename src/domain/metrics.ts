import {
  NOT_EXECUTED,
  OPEN_DEFECT_STATUSES,
  SEVERITIES,
  type Defect,
  type Execution,
  type RunStatus,
  type Severity,
  type TestCase,
} from './types';

/** Newest first: by execution date, then by the time the record was entered. */
export function compareExecutionsDesc(a: Execution, b: Execution): number {
  if (a.executedOn !== b.executedOn) return a.executedOn < b.executedOn ? 1 : -1;
  if (a.recordedAt !== b.recordedAt) return a.recordedAt < b.recordedAt ? 1 : -1;
  return 0;
}

/**
 * Map of testCaseId -> most recent execution. Runs are stored in the order they were
 * recorded, so on an exact tie (same date and timestamp) the later one wins.
 */
export function latestExecutions(executions: Execution[]): Map<string, Execution> {
  const latest = new Map<string, Execution>();
  for (const ex of executions) {
    const current = latest.get(ex.testCaseId);
    if (!current || compareExecutionsDesc(ex, current) <= 0) latest.set(ex.testCaseId, ex);
  }
  return latest;
}

export function executionHistory(testCaseId: string, executions: Execution[]): Execution[] {
  // Reversed first so exact ties list the most recently recorded run first (sort is stable).
  return executions.filter((e) => e.testCaseId === testCaseId).reverse().sort(compareExecutionsDesc);
}

export function runStatusOf(testCaseId: string, latest: Map<string, Execution>): RunStatus {
  return latest.get(testCaseId)?.status ?? NOT_EXECUTED;
}

/** Percentage rounded to one decimal place; 0 when the denominator is 0. */
export function percent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Math.round((part / whole) * 1000) / 10;
}

export interface ExecutionSummary {
  /** Test cases in execution scope (Deprecated cases are excluded). */
  total: number;
  deprecated: number;
  passed: number;
  failed: number;
  blocked: number;
  notExecuted: number;
  executed: number;
  /** executed / total, as a percentage. */
  progress: number;
  /** passed / executed, as a percentage (pass rate of what has been run). */
  passRate: number;
  /** passed / total, as a percentage (how much of scope is verified green). */
  passOfTotal: number;
  defects: number;
  openDefects: number;
  severity: Record<Severity, number>;
}

export function summarise(
  cases: TestCase[],
  executions: Execution[],
  defects: Defect[],
): ExecutionSummary {
  const inScope = cases.filter((c) => c.status !== 'Deprecated');
  const latest = latestExecutions(executions);
  const counts = { Passed: 0, Failed: 0, Blocked: 0, [NOT_EXECUTED]: 0 } as Record<RunStatus, number>;
  for (const tc of inScope) counts[runStatusOf(tc.id, latest)]++;

  const severity = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<Severity, number>;
  for (const d of defects) severity[d.severity]++;

  const total = inScope.length;
  const executed = counts.Passed + counts.Failed + counts.Blocked;
  return {
    total,
    deprecated: cases.length - inScope.length,
    passed: counts.Passed,
    failed: counts.Failed,
    blocked: counts.Blocked,
    notExecuted: counts[NOT_EXECUTED],
    executed,
    progress: percent(executed, total),
    passRate: percent(counts.Passed, executed),
    passOfTotal: percent(counts.Passed, total),
    defects: defects.length,
    openDefects: defects.filter((d) => OPEN_DEFECT_STATUSES.includes(d.status)).length,
    severity,
  };
}

export interface GroupRow {
  key: string;
  total: number;
  passed: number;
  failed: number;
  blocked: number;
  notExecuted: number;
  passRate: number;
}

/** Per-module (or any other grouping) breakdown of in-scope cases. */
export function breakdownBy(
  cases: TestCase[],
  executions: Execution[],
  keyOf: (tc: TestCase) => string,
): GroupRow[] {
  const latest = latestExecutions(executions);
  const rows = new Map<string, GroupRow>();
  for (const tc of cases) {
    if (tc.status === 'Deprecated') continue;
    const key = keyOf(tc);
    const row =
      rows.get(key) ??
      { key, total: 0, passed: 0, failed: 0, blocked: 0, notExecuted: 0, passRate: 0 };
    row.total++;
    const s = runStatusOf(tc.id, latest);
    if (s === 'Passed') row.passed++;
    else if (s === 'Failed') row.failed++;
    else if (s === 'Blocked') row.blocked++;
    else row.notExecuted++;
    rows.set(key, row);
  }
  return [...rows.values()]
    .map((r) => ({ ...r, passRate: percent(r.passed, r.passed + r.failed + r.blocked) }))
    .sort((a, b) => a.key.localeCompare(b.key));
}

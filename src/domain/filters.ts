import { latestExecutions, runStatusOf } from './metrics';
import type { Defect, Execution, Priority, RunStatus, TestCase, TestType } from './types';

export interface CaseFilters {
  module?: string;
  priority?: Priority;
  type?: TestType;
  runStatus?: RunStatus;
  search?: string;
}

export const hasCaseLevelFilter = (f: CaseFilters) =>
  Boolean(f.priority || f.type || f.runStatus || f.search?.trim());

export function filterCases(
  cases: TestCase[],
  executions: Execution[],
  f: CaseFilters,
): TestCase[] {
  const latest = f.runStatus ? latestExecutions(executions) : undefined;
  const q = f.search?.trim().toLowerCase();
  return cases.filter((tc) => {
    if (f.module && tc.module !== f.module) return false;
    if (f.priority && tc.priority !== f.priority) return false;
    if (f.type && tc.type !== f.type) return false;
    if (latest && runStatusOf(tc.id, latest) !== f.runStatus) return false;
    if (q) {
      const haystack = `${tc.caseId} ${tc.scenario} ${tc.feature} ${tc.module}`.toLowerCase();
      if (!haystack.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Defects that belong to a filtered view of test cases.
 * - Defects linked to a test case are included when that case is in the filtered set.
 * - Unlinked defects can only be matched on module, so they are included when no
 *   case-level filter (priority / type / status / search) is active and the module matches.
 */
export function filterDefectsForCases(
  defects: Defect[],
  filteredCases: TestCase[],
  f: CaseFilters,
): Defect[] {
  const caseLevel = hasCaseLevelFilter(f);
  if (!caseLevel && !f.module) return defects;
  const ids = new Set(filteredCases.map((c) => c.id));
  return defects.filter((d) => {
    if (d.testCaseId) return ids.has(d.testCaseId);
    if (caseLevel) return false;
    return !f.module || d.module === f.module;
  });
}

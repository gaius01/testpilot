// Release environments: a project is tested in one environment at a time (e.g. Dev),
// and the whole project moves to the next one (UAT, then Production) only when every
// in-scope test case has passed there and no defect is still open.
import { latestExecutions } from './metrics';
import {
  DEFAULT_ENVIRONMENTS,
  OPEN_DEFECT_STATUSES,
  type AppData,
  type Defect,
  type Environment,
  type Project,
  type TestCase,
} from './types';
import { uid } from './ids';

const firstEnvId = (p: Pick<Project, 'environments'>) => p.environments[0]?.id ?? DEFAULT_ENVIRONMENTS[0].id;

/**
 * Fills in fields added after data may have been saved (old backups, browser storage,
 * older server rows): environments default to Dev → UAT → Production with everything so
 * far recorded in the first one; QA engineer and remarks default to empty.
 */
export function normaliseData(data: AppData): AppData {
  const projects = data.projects.map((p) => {
    const environments = Array.isArray(p.environments) && p.environments.length ? p.environments : DEFAULT_ENVIRONMENTS.map((e) => ({ ...e }));
    const currentEnvId = environments.some((e) => e.id === p.currentEnvId) ? p.currentEnvId : environments[0].id;
    return { ...p, qaEngineer: p.qaEngineer ?? '', environments, currentEnvId, stageHistory: Array.isArray(p.stageHistory) ? p.stageHistory : [] };
  });
  const fallback = new Map(projects.map((p) => [p.id, firstEnvId(p)]));
  const withEnv = <T extends { projectId: string; environmentId?: string }>(x: T): T =>
    x.environmentId ? x : { ...x, environmentId: fallback.get(x.projectId) ?? DEFAULT_ENVIRONMENTS[0].id };
  const defects = data.defects.map((d) => withEnv({ ...d, remarks: Array.isArray(d.remarks) ? d.remarks : [], ticketUrl: d.ticketUrl ?? '' }));
  const prds = (Array.isArray(data.prds) ? data.prds : []).map((x) => ({ ...x, ticketUrl: x.ticketUrl ?? '', content: x.content ?? '' }));
  return { ...data, projects, executions: data.executions.map(withEnv), defects, prds };
}

export const envById = (p: Project | undefined, id: string | undefined): Environment | undefined =>
  p?.environments.find((e) => e.id === id);

export const envName = (p: Project | undefined, id: string | undefined): string => envById(p, id)?.name ?? '—';

export function envPosition(p: Project) {
  const index = Math.max(0, p.environments.findIndex((e) => e.id === p.currentEnvId));
  return {
    index,
    current: p.environments[index],
    next: p.environments[index + 1] as Environment | undefined,
    /** In the last environment (production): nothing left to move to. */
    final: index === p.environments.length - 1,
  };
}

/**
 * Reached the last environment (production). Nothing is tested there: moving to it
 * releases the project, so its results and defects stay as they were in the previous one.
 */
export const isReleased = (p: Project) => p.environments.length > 1 && envPosition(p).final;

/** The move that released the project to production, if it has been released. */
export const releaseMove = (p: Project) => (isReleased(p) ? [...p.stageHistory].reverse().find((m) => m.to === p.currentEnvId) : undefined);

/** Environment whose results the dashboard shows: the current one, or the last tested one once released. */
export const resultsEnvId = (p: Project) => (isReleased(p) ? p.environments[p.environments.length - 2].id : p.currentEnvId);

/** Environments that hold (or will hold) test results: every reached one except production. */
export function testedEnvironments(p: Project): Environment[] {
  const { index } = envPosition(p);
  return p.environments.slice(0, isReleased(p) ? index : index + 1);
}

export const RELEASED_MESSAGE = 'Released to production: no testing happens in production';

/** When the project arrived in its current environment (creation date for the first one). */
export function arrivedAt(p: Project): string {
  return [...p.stageHistory].reverse().find((m) => m.to === p.currentEnvId)?.at ?? p.createdAt;
}

export interface Readiness {
  ready: boolean;
  blockers: string[];
  inScope: number;
  passed: number;
  failed: TestCase[];
  blocked: TestCase[];
  notExecuted: TestCase[];
  openDefects: Defect[];
}

/** What stands between the project and its next environment. */
export function releaseReadiness(data: AppData, projectId: string): Readiness {
  const project = data.projects.find((p) => p.id === projectId);
  const empty: Readiness = { ready: false, blockers: [], inScope: 0, passed: 0, failed: [], blocked: [], notExecuted: [], openDefects: [] };
  if (!project) return { ...empty, blockers: ['Project not found'] };
  const { next } = envPosition(project);
  const cases = data.testCases.filter((t) => t.projectId === projectId && t.status !== 'Deprecated');
  const latest = latestExecutions(data.executions.filter((e) => e.projectId === projectId && e.environmentId === project.currentEnvId));
  const r: Readiness = { ...empty, inScope: cases.length };
  for (const tc of cases) {
    const s = latest.get(tc.id)?.status;
    if (s === 'Passed') r.passed++;
    else if (s === 'Failed') r.failed.push(tc);
    else if (s === 'Blocked') r.blocked.push(tc);
    else r.notExecuted.push(tc);
  }
  // Bugs belong to the environment they were found in: only this environment's open ones block.
  r.openDefects = data.defects.filter((d) => d.projectId === projectId && d.environmentId === project.currentEnvId && OPEN_DEFECT_STATUSES.includes(d.status));

  const list = (cs: TestCase[]) => cs.slice(0, 5).map((c) => c.caseId).join(', ') + (cs.length > 5 ? ` and ${cs.length - 5} more` : '');
  if (!next) r.blockers.push(isReleased(project) ? `Already released to ${envName(project, project.currentEnvId)}` : `${envName(project, project.currentEnvId)} is the final environment`);
  if (!cases.length) r.blockers.push('There are no test cases in scope');
  if (r.notExecuted.length) r.blockers.push(`${r.notExecuted.length} not executed yet: ${list(r.notExecuted)}`);
  if (r.failed.length) r.blockers.push(`${r.failed.length} failed: ${list(r.failed)}`);
  if (r.blocked.length) r.blockers.push(`${r.blocked.length} blocked: ${list(r.blocked)}`);
  if (r.openDefects.length) {
    const ids = r.openDefects.slice(0, 5).map((d) => `${d.bugId} (${d.status})`).join(', ');
    r.blockers.push(`${r.openDefects.length} open defect${r.openDefects.length > 1 ? 's' : ''} to retest and close: ${ids}${r.openDefects.length > 5 ? ' …' : ''}`);
  }
  r.ready = r.blockers.length === 0;
  return r;
}

/**
 * Applies an edited, ordered list of environment names to a project.
 * Environments up to and including the current one already hold results, so they
 * keep their place and id (they can only be renamed); later ones can be freely
 * added, removed or reordered.
 */
export function applyEnvironmentNames(
  names: string[],
  existing?: Pick<Project, 'environments' | 'currentEnvId'>,
): { environments: Environment[] } | { error: string } {
  const clean = names.map((n) => n.trim()).filter(Boolean);
  if (clean.length < 2) return { error: 'Add at least two environments: one or more to test in, then production last' };
  const seen = new Set<string>();
  for (const n of clean) {
    if (n.length > 40) return { error: `"${n.slice(0, 20)}…" is too long (40 characters at most)` };
    if (seen.has(n.toLowerCase())) return { error: `"${n}" is listed twice` };
    seen.add(n.toLowerCase());
  }
  if (!existing) {
    const defaults = new Map(DEFAULT_ENVIRONMENTS.map((e) => [e.name.toLowerCase(), e.id]));
    return { environments: clean.map((name) => ({ id: defaults.get(name.toLowerCase()) ?? `env-${uid()}`, name })) };
  }
  const index = Math.max(0, existing.environments.findIndex((e) => e.id === existing.currentEnvId));
  const locked = existing.environments.slice(0, index + 1);
  if (clean.length < locked.length) {
    return { error: `The first ${locked.length} environment(s) already have results (${locked.map((e) => e.name).join(', ')}) and can't be removed` };
  }
  const later = existing.environments.slice(index + 1);
  return {
    environments: clean.map((name, i) =>
      i < locked.length
        ? { id: locked[i].id, name }
        : { id: later.find((e) => e.name.toLowerCase() === name.toLowerCase())?.id ?? `env-${uid()}`, name },
    ),
  };
}

/**
 * A defect that was closed after its linked test case passed a later run: shown as
 * "Fixed & retested" so it is clear the case once failed but now passes.
 */
export function fixedAndRetested(d: Defect, data: Pick<AppData, 'executions'>): boolean {
  if (d.status !== 'Closed' || !d.testCaseId) return false;
  return data.executions.some((e) => e.testCaseId === d.testCaseId && e.status === 'Passed' && e.recordedAt >= d.createdAt);
}

/** Pre-filled sign-off summary for a move, listing what was tested and which bugs were fixed. */
export function signOffDraft(data: AppData, projectId: string): string {
  const project = data.projects.find((p) => p.id === projectId);
  if (!project) return '';
  const { current } = envPosition(project);
  const r = releaseReadiness(data, projectId);
  const fixed = data.defects.filter((d) => d.projectId === projectId && d.environmentId === current.id && fixedAndRetested(d, data));
  const lines = [`All ${r.inScope} test case${r.inScope === 1 ? '' : 's'} passed in ${current.name}.`];
  if (fixed.length) lines.push(`Fixed and retested: ${fixed.map((d) => d.bugId).join(', ')}.`);
  lines.push('No open defects.');
  return lines.join(' ');
}

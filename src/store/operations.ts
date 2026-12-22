// Pure, validated state transitions. Every mutation of AppData goes through here,
// so the UI and the automated tests exercise exactly the same rules.
import { todayIso, uid } from '../domain/ids';
import {
  isValid,
  validateDefect,
  validateExecution,
  validatePrd,
  validateProject,
  validateTestCase,
  type ValidationErrors,
} from '../domain/validation';
import { RELEASED_MESSAGE, applyEnvironmentNames, envPosition, isReleased, releaseReadiness, resultsEnvId } from '../domain/environments';
import { OPEN_DEFECT_STATUSES } from '../domain/types';
import { DEFAULT_ENVIRONMENTS, type Remark, type AppData, type Defect, type Execution, type Prd, type Project, type TestCase } from '../domain/types';

export type OpResult =
  | { ok: true; data: AppData; id: string }
  | { ok: false; errors: ValidationErrors };

const fail = (errors: ValidationErrors): OpResult => ({ ok: false, errors });
const nowIso = () => new Date().toISOString();

/** Trim every string property so stored data never carries stray whitespace. */
function trimStrings<T extends object>(obj: T): T {
  const out = { ...obj } as Record<string, unknown>;
  for (const [k, v] of Object.entries(out)) if (typeof v === 'string') out[k] = v.trim();
  return out as T;
}

export function moduleList(data: AppData, projectId: string): string[] {
  const project = data.projects.find((p) => p.id === projectId);
  const set = new Set<string>(project?.modules ?? []);
  for (const tc of data.testCases) if (tc.projectId === projectId) set.add(tc.module);
  return [...set].filter(Boolean).sort((a, b) => a.localeCompare(b));
}

const withModule = (data: AppData, projectId: string, module: string): Project[] =>
  data.projects.map((p) =>
    p.id === projectId && module && !p.modules.includes(module)
      ? { ...p, modules: [...p.modules, module] }
      : p,
  );

// ---------------------------------------------------------------- projects

/**
 * Creates or updates a project. environmentNames, when given, is the ordered list of
 * environments (default Dev, UAT, Production for a new project).
 */
export function saveProject(data: AppData, input: Partial<Project>, environmentNames?: string[]): OpResult {
  // Stage and history only change through moveToNextEnvironment.
  const { environments: _e, currentEnvId: _c, stageHistory: _h, ...rest } = input;
  const clean = trimStrings({ ...rest, modules: input.modules ?? [] });
  clean.modules = [...new Set(clean.modules.map((m) => m.trim()).filter(Boolean))];
  const errors = validateProject(clean, data.projects);
  const existing = clean.id ? data.projects.find((p) => p.id === clean.id) : undefined;
  if (clean.id && !existing) return fail({ id: 'Project not found' });
  const envs = environmentNames
    ? applyEnvironmentNames(environmentNames, existing)
    : { environments: existing?.environments ?? DEFAULT_ENVIRONMENTS.map((e) => ({ ...e })) };
  if ('error' in envs) errors.environments = envs.error;
  if (!isValid(errors) || 'error' in envs) return fail(errors);

  if (existing) {
    const updated: Project = { ...existing, ...clean, environments: envs.environments } as Project;
    return {
      ok: true,
      id: updated.id,
      data: { ...data, projects: data.projects.map((p) => (p.id === updated.id ? updated : p)) },
    };
  }
  const project: Project = {
    id: uid(),
    name: clean.name!,
    description: clean.description ?? '',
    qaEngineer: clean.qaEngineer!,
    modules: clean.modules,
    environments: envs.environments,
    currentEnvId: envs.environments[0].id,
    stageHistory: [],
    createdAt: nowIso(),
  };
  return { ok: true, id: project.id, data: { ...data, projects: [...data.projects, project] } };
}

export function deleteProject(data: AppData, projectId: string): AppData {
  const keep = <T extends { projectId: string }>(list: T[]) =>
    list.filter((x) => x.projectId !== projectId);
  return {
    ...data,
    projects: data.projects.filter((p) => p.id !== projectId),
    testCases: keep(data.testCases),
    executions: keep(data.executions),
    defects: keep(data.defects),
    prds: keep(data.prds),
  };
}

export function addModule(data: AppData, projectId: string, module: string): OpResult {
  const name = module.trim();
  if (!name) return fail({ module: 'Module name is required' });
  if (moduleList(data, projectId).some((m) => m.toLowerCase() === name.toLowerCase())) {
    return fail({ module: `Module "${name}" already exists` });
  }
  return { ok: true, id: projectId, data: { ...data, projects: withModule(data, projectId, name) } };
}

/**
 * Moves the whole project to its next environment (e.g. Dev → UAT). Allowed only when
 * every in-scope case passed in the current environment and no defect is open; the
 * new environment starts with no results, so every case is tested there again.
 */
export function moveToNextEnvironment(
  data: AppData,
  projectId: string,
  /** by: the developer who moved it; confirmedBy: the QA engineer who approved it. */
  details: { by?: string; confirmedBy?: string; note?: string } = {},
  now: Date = new Date(),
): OpResult {
  const project = data.projects.find((p) => p.id === projectId);
  if (!project) return fail({ projectId: 'Project not found' });
  const { current, next } = envPosition(project);
  const readiness = releaseReadiness(data, projectId);
  if (!next || !readiness.ready) return fail({ stage: readiness.blockers.join('\n') });
  // A move is a sign-off: someone must put their name to it and say what was confirmed.
  const errors: ValidationErrors = {};
  if (!details.by?.trim()) errors.by = 'Enter the developer who moved it';
  if (!details.confirmedBy?.trim()) errors.confirmedBy = 'Enter the QA engineer approving the move';
  if (!details.note?.trim()) errors.note = 'Add a sign-off summary of what was tested and confirmed';
  if (!isValid(errors)) return fail(errors);
  const updated: Project = {
    ...project,
    currentEnvId: next.id,
    stageHistory: [
      ...project.stageHistory,
      {
        from: current.id,
        to: next.id,
        at: now.toISOString(),
        by: details.by?.trim() ?? '',
        ...(details.confirmedBy?.trim() ? { confirmedBy: details.confirmedBy.trim() } : {}),
        note: details.note?.trim() ?? '',
      },
    ],
  };
  return { ok: true, id: projectId, data: { ...data, projects: data.projects.map((p) => (p.id === projectId ? updated : p)) } };
}

// -------------------------------------------------------------- test cases

export function saveTestCase(data: AppData, input: Partial<TestCase>): OpResult {
  const clean = trimStrings(input);
  if (!data.projects.some((p) => p.id === clean.projectId)) {
    return fail({ projectId: 'Select a project before adding test cases' });
  }
  const errors = validateTestCase(clean, data.testCases);
  // '' unlinks; leaving the field out keeps the current link.
  if ('prdId' in clean && !clean.prdId) clean.prdId = undefined;
  else if (clean.prdId && !data.prds.some((p) => p.id === clean.prdId && p.projectId === clean.projectId)) errors.prdId = 'That PRD is not in this project';
  if (!isValid(errors)) return fail(errors);

  const ts = nowIso();
  let testCases: TestCase[];
  let id: string;
  if (clean.id) {
    const existing = data.testCases.find((t) => t.id === clean.id);
    if (!existing) return fail({ id: 'Test case not found' });
    if (existing.projectId !== clean.projectId) {
      return fail({ projectId: 'A test case cannot be moved to another project' });
    }
    const updated = { ...existing, ...clean, updatedAt: ts } as TestCase;
    testCases = data.testCases.map((t) => (t.id === updated.id ? updated : t));
    id = updated.id;
  } else {
    const created: TestCase = {
      ...(clean as TestCase),
      preconditions: clean.preconditions ?? '',
      testData: clean.testData ?? '',
      id: uid(),
      createdAt: ts,
      updatedAt: ts,
    };
    testCases = [...data.testCases, created];
    id = created.id;
  }
  return {
    ok: true,
    id,
    data: { ...data, testCases, projects: withModule(data, clean.projectId!, clean.module!) },
  };
}

/**
 * Creates many test cases at once (file import). All-or-nothing: if any case is
 * invalid nothing is saved, and the error names the case that failed.
 */
export function importTestCases(data: AppData, projectId: string, inputs: Partial<TestCase>[]): OpResult {
  if (!data.projects.some((p) => p.id === projectId)) return fail({ projectId: 'Select a project to import into' });
  if (!inputs.length) return fail({ file: 'There are no test cases to import' });
  let next = data;
  for (const [i, raw] of inputs.entries()) {
    // Preview rows carry a temporary id; imported cases are always new records.
    const { id: _preview, createdAt: _c, updatedAt: _u, ...input } = raw;
    const r = saveTestCase(next, { ...input, projectId });
    if (!r.ok) {
      const label = input.caseId?.trim() || `row ${i + 1}`;
      return fail({ file: `${label}: ${Object.values(r.errors).join('; ')}` });
    }
    next = r.data;
  }
  return { ok: true, id: projectId, data: next };
}

// -------------------------------------------------------------- PRDs

/** Creates or updates a PRD (requirements document) in a project. */
export function savePrd(data: AppData, input: Partial<Prd>): OpResult {
  const clean = { ...trimStrings({ ...input, content: undefined }), content: (input.content ?? '').replace(/\r\n?/g, '\n').trim() };
  if (!data.projects.some((p) => p.id === clean.projectId)) return fail({ projectId: 'Select a project first' });
  const errors = validatePrd(clean, data.prds);
  if (!isValid(errors)) return fail(errors);
  const ts = nowIso();
  if (clean.id) {
    const existing = data.prds.find((p) => p.id === clean.id);
    if (!existing) return fail({ id: 'PRD not found' });
    if (existing.projectId !== clean.projectId) return fail({ projectId: 'A PRD cannot be moved to another project' });
    const updated: Prd = { ...existing, title: clean.title!, ticketUrl: clean.ticketUrl ?? '', content: clean.content, updatedAt: ts };
    return { ok: true, id: updated.id, data: { ...data, prds: data.prds.map((p) => (p.id === updated.id ? updated : p)) } };
  }
  const prd: Prd = { id: uid(), projectId: clean.projectId!, title: clean.title!, ticketUrl: clean.ticketUrl ?? '', content: clean.content, createdAt: ts, updatedAt: ts };
  return { ok: true, id: prd.id, data: { ...data, prds: [...data.prds, prd] } };
}

/** Deletes a PRD. Test cases written for it are kept, without the link. */
export function deletePrd(data: AppData, prdId: string): AppData {
  const ts = nowIso();
  return {
    ...data,
    prds: data.prds.filter((p) => p.id !== prdId),
    testCases: data.testCases.map((t) => (t.prdId === prdId ? { ...t, prdId: undefined, updatedAt: ts } : t)),
  };
}

/** Deletes the case and its execution history. Linked defects are kept but unlinked. */
export function deleteTestCase(data: AppData, testCaseId: string): AppData {
  return {
    ...data,
    testCases: data.testCases.filter((t) => t.id !== testCaseId),
    executions: data.executions.filter((e) => e.testCaseId !== testCaseId),
    defects: data.defects.map((d) =>
      d.testCaseId === testCaseId
        ? { ...d, testCaseId: undefined, executionId: undefined, updatedAt: nowIso() }
        : d,
    ),
  };
}

// -------------------------------------------------------------- executions

/**
 * Records a new execution run, or updates an existing run when input.id is set.
 * Execution data is stored separately from the test case, so the test case
 * definition is never modified by recording results.
 */
export function saveExecution(
  data: AppData,
  input: Partial<Execution>,
  today: string = todayIso(),
): OpResult {
  const clean = trimStrings(input);
  const errors = validateExecution(clean, today);
  const tc = data.testCases.find((t) => t.id === clean.testCaseId);
  if (clean.testCaseId && !tc) errors.testCaseId = 'Linked test case does not exist';
  if (tc && clean.projectId && tc.projectId !== clean.projectId) {
    errors.testCaseId = 'Test case belongs to a different project';
  }
  if (tc && tc.status === 'Deprecated' && !clean.id) {
    errors.testCaseId = 'Deprecated test cases cannot be executed';
  }
  const tcProject = tc && data.projects.find((p) => p.id === tc.projectId);
  if (tcProject && isReleased(tcProject) && !clean.id) errors.testCaseId = RELEASED_MESSAGE;
  if (!isValid(errors)) return fail(errors);

  const ts = nowIso();
  if (clean.id) {
    const existing = data.executions.find((e) => e.id === clean.id);
    if (!existing) return fail({ id: 'Execution not found' });
    if (existing.testCaseId !== clean.testCaseId) {
      return fail({ testCaseId: 'An execution cannot be moved to another test case' });
    }
    // A run stays in the environment it was recorded in.
    const updated: Execution = { ...existing, ...clean, environmentId: existing.environmentId, updatedAt: ts } as Execution;
    if (!clean.evidence) delete updated.evidence;
    return {
      ok: true,
      id: updated.id,
      data: {
        ...data,
        executions: data.executions.map((e) => (e.id === updated.id ? updated : e)),
      },
    };
  }
  const created: Execution = {
    ...(clean as Execution),
    actualResult: clean.actualResult ?? '',
    notes: clean.notes ?? '',
    tester: clean.tester ?? '',
    projectId: tc!.projectId,
    // New runs are always recorded in the project's current environment.
    environmentId: data.projects.find((p) => p.id === tc!.projectId)!.currentEnvId,
    id: uid(),
    recordedAt: ts,
    updatedAt: ts,
  };
  return { ok: true, id: created.id, data: { ...data, executions: [...data.executions, created] } };
}

export function deleteExecution(data: AppData, executionId: string): AppData {
  return {
    ...data,
    executions: data.executions.filter((e) => e.id !== executionId),
    defects: data.defects.map((d) =>
      d.executionId === executionId ? { ...d, executionId: undefined, updatedAt: nowIso() } : d,
    ),
  };
}

// ----------------------------------------------------------------- defects

export function saveDefect(data: AppData, input: Partial<Defect>): OpResult {
  const clean = trimStrings(input);
  if (!data.projects.some((p) => p.id === clean.projectId)) {
    return fail({ projectId: 'Select a project before raising defects' });
  }
  if (!clean.testCaseId) clean.testCaseId = undefined;
  if (!clean.executionId) clean.executionId = undefined;

  const errors = validateDefect(clean, data.defects);
  if (clean.testCaseId) {
    const tc = data.testCases.find((t) => t.id === clean.testCaseId);
    if (!tc || tc.projectId !== clean.projectId) {
      errors.testCaseId = 'Linked test case must exist in this project';
    }
  }
  if (clean.executionId) {
    const ex = data.executions.find((e) => e.id === clean.executionId);
    if (!ex || ex.testCaseId !== clean.testCaseId) {
      errors.executionId = 'Linked execution must belong to the linked test case';
    } else if (ex.status !== 'Failed') {
      errors.executionId = 'Defects can only be raised from a Failed execution';
    }
  }
  const project = data.projects.find((p) => p.id === clean.projectId)!;
  if (!clean.environmentId) {
    // Found where the failed run was made, otherwise where testing is now.
    clean.environmentId = data.executions.find((e) => e.id === clean.executionId)?.environmentId ?? resultsEnvId(project);
  } else if (!project.environments.some((e) => e.id === clean.environmentId)) {
    errors.environmentId = 'Select one of the project\'s environments';
  } else if (isReleased(project) && clean.environmentId === project.currentEnvId && !data.defects.some((d) => d.id === clean.id && d.environmentId === clean.environmentId)) {
    errors.environmentId = RELEASED_MESSAGE;
  }
  if (!isValid(errors)) return fail(errors);

  const ts = nowIso();
  if (clean.id) {
    const existing = data.defects.find((d) => d.id === clean.id);
    if (!existing) return fail({ id: 'Defect not found' });
    const updated = { ...existing, ...clean, updatedAt: ts } as Defect;
    if (!clean.evidence) delete updated.evidence;
    return {
      ok: true,
      id: updated.id,
      data: { ...data, defects: data.defects.map((d) => (d.id === updated.id ? updated : d)) },
    };
  }
  const created: Defect = {
    ...(clean as Defect),
    description: clean.description ?? '',
    preconditions: clean.preconditions ?? '',
    remarks: clean.remarks ?? [],
    ticketUrl: clean.ticketUrl ?? '',
    id: uid(),
    createdAt: ts,
    updatedAt: ts,
  };
  return { ok: true, id: created.id, data: { ...data, defects: [...data.defects, created] } };
}

/** Defect statuses waiting on a retest. */
export const AWAITING_RETEST = ['Fixed', 'Ready for Retest'] as const;

/** The case's defects found in the current environment that are waiting on a retest. */
export function defectsAwaitingRetest(data: AppData, testCaseId: string): Defect[] {
  const tc = data.testCases.find((t) => t.id === testCaseId);
  const envId = data.projects.find((p) => p.id === tc?.projectId)?.currentEnvId;
  return data.defects.filter((d) => d.testCaseId === testCaseId && d.environmentId === envId && (AWAITING_RETEST as readonly string[]).includes(d.status));
}

/** Retest passed: close the case's defects that were waiting on a retest. */
export function closeRetestedDefects(data: AppData, testCaseId: string): OpResult {
  const ids = new Set(defectsAwaitingRetest(data, testCaseId).map((d) => d.id));
  if (!ids.size) return fail({ status: 'No defects are waiting on a retest' });
  const ts = nowIso();
  return {
    ok: true,
    id: testCaseId,
    data: { ...data, defects: data.defects.map((d) => (ids.has(d.id) ? { ...d, status: 'Closed', updatedAt: ts } : d)) },
  };
}

export interface RetestInput {
  status: 'Passed' | 'Failed';
  /** Required: the retester's remark, saved on the defect with their name. */
  remark: string;
  actualResult?: string;
  notes?: string;
  tester?: string;
  executedOn: string;
}

/**
 * Retests an open defect. The result is recorded as a run of the linked test case in
 * the current environment; Passed closes the defect, Failed reopens it.
 */
export function retestDefect(data: AppData, defectId: string, input: RetestInput, today: string = todayIso()): OpResult {
  const defect = data.defects.find((d) => d.id === defectId);
  if (!defect) return fail({ id: 'Defect not found' });
  if (!OPEN_DEFECT_STATUSES.includes(defect.status)) return fail({ status: `${defect.bugId} is already ${defect.status}` });
  const defectProject = data.projects.find((p) => p.id === defect.projectId);
  if (defectProject && isReleased(defectProject)) return fail({ status: RELEASED_MESSAGE });
  if (defectProject && defect.environmentId !== defectProject.currentEnvId) {
    const found = defectProject.environments.find((e) => e.id === defect.environmentId)?.name ?? 'another environment';
    return fail({ status: `${defect.bugId} was found in ${found}: bugs are retested only in the environment they were found in` });
  }
  const errors: ValidationErrors = {};
  if (!input.remark?.trim()) errors.remark = 'A remark is required: say what you checked and the outcome';
  if (!input.tester?.trim()) errors.tester = 'Enter your name: the remark is signed with it';
  if (!isValid(errors)) return fail(errors);
  let next = data;
  if (defect.testCaseId) {
    const run = saveExecution(data, {
      testCaseId: defect.testCaseId,
      projectId: defect.projectId,
      status: input.status,
      actualResult: input.actualResult ?? '',
      notes: input.notes?.trim() || `Retest of ${defect.bugId}`,
      tester: input.tester ?? '',
      executedOn: input.executedOn,
    }, today);
    if (!run.ok) return run;
    next = run.data;
  } else if (input.status === 'Failed' && !input.actualResult?.trim()) {
    return fail({ actualResult: 'Actual Result is required when a retest fails' });
  }
  const status = input.status === 'Passed' ? 'Closed' : 'Reopened';
  const project = data.projects.find((p) => p.id === defect.projectId);
  const env = project?.environments.find((e) => e.id === project.currentEnvId)?.name;
  const ts = nowIso();
  const remark: Remark = { text: input.remark.trim(), by: input.tester!.trim(), at: ts, context: `Retest ${input.status.toLowerCase()}${env ? ` in ${env}` : ''}` };
  return {
    ok: true,
    id: defectId,
    data: { ...next, defects: next.defects.map((d) => (d.id === defectId ? { ...d, status, remarks: [...d.remarks, remark], updatedAt: ts } : d)) },
  };
}

/** Adds an optional named remark to a defect (e.g. a lead's approval or a developer's note). */
export function addDefectRemark(data: AppData, defectId: string, input: { text: string; by: string }): OpResult {
  const defect = data.defects.find((d) => d.id === defectId);
  if (!defect) return fail({ id: 'Defect not found' });
  const errors: ValidationErrors = {};
  if (!input.text?.trim()) errors.remark = 'Write the remark';
  if (!input.by?.trim()) errors.by = 'Enter your name: the remark is signed with it';
  if (!isValid(errors)) return fail(errors);
  const ts = nowIso();
  const remark: Remark = { text: input.text.trim(), by: input.by.trim(), at: ts };
  return {
    ok: true,
    id: defectId,
    data: { ...data, defects: data.defects.map((d) => (d.id === defectId ? { ...d, remarks: [...d.remarks, remark], updatedAt: ts } : d)) },
  };
}

export function deleteDefect(data: AppData, defectId: string): AppData {
  return { ...data, defects: data.defects.filter((d) => d.id !== defectId) };
}

/** Pre-fills a defect report from a failed execution, carrying over the case details. */
export function defectDraftFromExecution(
  tc: TestCase,
  execution: Execution | undefined,
): Partial<Defect> {
  return {
    projectId: tc.projectId,
    testCaseId: tc.id,
    executionId: execution?.status === 'Failed' ? execution.id : undefined,
    environmentId: execution?.environmentId,
    title: `${tc.feature}: ${tc.scenario}`.slice(0, 120),
    module: tc.module,
    preconditions: tc.preconditions,
    stepsToReproduce: tc.steps,
    expectedResult: tc.expectedResult,
    actualResult: execution?.actualResult ?? '',
    evidence: execution?.evidence,
    priority: tc.priority,
    severity: tc.priority === 'Critical' ? 'Critical' : tc.priority === 'High' ? 'Major' : 'Minor',
    status: 'New',
    description: execution?.notes ?? '',
  };
}

import { describe, expect, it } from 'vitest';
import { applyEnvironmentNames, envPosition, normaliseData, releaseReadiness } from '../src/domain/environments';
import { buildReport, projectSlice } from '../src/domain/report';
import { emptyData, type AppData } from '../src/domain/types';
import { parseData } from '../src/store/persistence';
import { TABLES, toRow } from '../src/store/remote';
import { sampleData, SAMPLE_PROJECT_ID } from '../src/data/sample';
import { fixedAndRetested, isReleased, releaseMove, resultsEnvId, signOffDraft } from '../src/domain/environments';
import {
  addDefectRemark,
  retestDefect,
  closeRetestedDefects,
  moveToNextEnvironment,
  saveDefect,
  saveExecution,
  saveProject,
  saveTestCase,
} from '../src/store/operations';
import { TODAY, caseInput, defectInput, execInput, ok, projectWithCase } from './fixtures';

const project = (d: AppData, id: string) => d.projects.find((p) => p.id === id)!;
const SIGN = { by: 'QA', confirmedBy: 'Dev lead', note: 'All passed' };
const pass = (d: AppData, caseId: string) => ok(saveExecution(d, execInput(caseId, { status: 'Passed', executedOn: TODAY }), TODAY)).data;

describe('environments on a project', () => {
  it('gives new projects Dev → UAT → Production, starting in Dev', () => {
    const p = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'A' }));
    const proj = project(p.data, p.id);
    expect(proj.environments.map((e) => e.name)).toEqual(['Dev', 'UAT', 'Production']);
    expect(proj.currentEnvId).toBe(proj.environments[0].id);
    expect(proj.stageHistory).toEqual([]);
  });

  it('accepts a custom ordered list and rejects duplicates or an empty list', () => {
    const p = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'A' }, ['QA', ' SIT ', 'Pre-prod', 'Live']));
    expect(project(p.data, p.id).environments.map((e) => e.name)).toEqual(['QA', 'SIT', 'Pre-prod', 'Live']);
    const dup = saveProject(emptyData(), { qaEngineer: 'QA', name: 'B' }, ['Dev', 'dev']);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.errors.environments).toMatch(/listed twice/);
    expect(saveProject(emptyData(), { qaEngineer: 'QA', name: 'C' }, [' ', '']).ok).toBe(false);
  });

  it('lets environments already reached be renamed but not removed', () => {
    const existing = { environments: [{ id: 'a', name: 'Dev' }, { id: 'b', name: 'UAT' }, { id: 'c', name: 'Prod' }], currentEnvId: 'b' };
    const renamed = applyEnvironmentNames(['Development', 'User acceptance', 'Staging', 'Prod'], existing);
    expect(renamed).toEqual({ environments: [{ id: 'a', name: 'Development' }, { id: 'b', name: 'User acceptance' }, { id: expect.stringMatching(/^env-/), name: 'Staging' }, { id: 'c', name: 'Prod' }] });
    expect(applyEnvironmentNames(['Dev', 'UAT'], { ...existing, currentEnvId: 'c' })).toEqual({ error: expect.stringMatching(/already have results/) });
    expect(applyEnvironmentNames(['Only'], undefined)).toEqual({ error: expect.stringMatching(/at least two/) });
  });

  it('normalises data saved before environments existed', () => {
    const legacy = JSON.stringify({
      version: 1,
      projects: [{ id: 'p', name: 'Old', description: '', modules: [], createdAt: '2026-01-01T00:00:00.000Z' }],
      testCases: [],
      executions: [{ id: 'x', projectId: 'p', testCaseId: 't', status: 'Passed' }],
      defects: [{ id: 'd', projectId: 'p', bugId: 'BUG-1' }],
    });
    const data = parseData(legacy);
    expect(data.projects[0]).toMatchObject({ currentEnvId: 'env-dev', stageHistory: [], qaEngineer: '' });
    expect(data.defects[0].remarks).toEqual([]);
    expect(data.projects[0].environments).toHaveLength(3);
    expect(data.executions[0].environmentId).toBe('env-dev');
    expect(data.defects[0].environmentId).toBe('env-dev');
    // Already-normalised data is unchanged.
    expect(normaliseData(sampleData())).toEqual(sampleData());
  });

  it('syncs the environment columns to the server', () => {
    const d = sampleData();
    const spec = (t: string) => TABLES.find((x) => x.table === t)!;
    const [projects, executions, defects] = [spec('projects'), spec('executions'), spec('defects')];
    expect(toRow(projects, d.projects[0] as never, 'u')).toMatchObject({ current_env_id: 'env-dev', stage_history: [], environments: d.projects[0].environments });
    expect(toRow(executions, d.executions[0] as never, 'u')).toMatchObject({ environment_id: 'env-dev' });
    expect(toRow(defects, d.defects[0] as never, 'u')).toMatchObject({ environment_id: 'env-dev' });
  });
});

describe('moving a project to the next environment', () => {
  it('lists what blocks the sample project', () => {
    const r = releaseReadiness(sampleData(), SAMPLE_PROJECT_ID);
    expect(r.ready).toBe(false);
    expect(r.blockers.join('\n')).toMatch(/2 not executed yet/);
    expect(r.blockers.join('\n')).toMatch(/5 failed/);
    expect(r.blockers.join('\n')).toMatch(/2 blocked/);
    expect(r.blockers.join('\n')).toMatch(/open defects to retest and close/);
    const move = moveToNextEnvironment(sampleData(), SAMPLE_PROJECT_ID);
    expect(move.ok).toBe(false);
  });

  it('requires a test case to move an empty project', () => {
    const p = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'Empty' }));
    expect(releaseReadiness(p.data, p.id).blockers).toContain('There are no test cases in scope');
  });

  it('moves when everything passed, records the move, and starts the next environment fresh', () => {
    const { data, projectId, caseId } = projectWithCase();
    const passed = pass(data, caseId);
    expect(releaseReadiness(passed, projectId).ready).toBe(true);

    const unsigned = moveToNextEnvironment(passed, projectId, { by: ' ', note: '' });
    expect(unsigned.ok).toBe(false);
    if (!unsigned.ok) expect(Object.keys(unsigned.errors).sort()).toEqual(['by', 'confirmedBy', 'note']);
    const moved = ok(moveToNextEnvironment(passed, projectId, { by: 'QA lead', confirmedBy: 'Dev', note: 'Dev confirmed UAT deploy' }, new Date('2026-12-20T10:00:00Z'))).data;
    const proj = project(moved, projectId);
    expect(envPosition(proj).current.name).toBe('UAT');
    expect(proj.stageHistory).toEqual([{ from: 'env-dev', to: 'env-uat', at: '2026-12-20T10:00:00.000Z', by: 'QA lead', confirmedBy: 'Dev', note: 'Dev confirmed UAT deploy' }]);

    // UAT has no results yet; Dev results are kept.
    expect(projectSlice(moved, projectId).executions).toHaveLength(0);
    expect(projectSlice(moved, projectId, 'env-dev').executions).toHaveLength(1);
    expect(buildReport(moved, projectId).summary.notExecuted).toBe(1);
    expect(buildReport(moved, projectId, undefined, 'env-dev').summary.passed).toBe(1);
    expect(releaseReadiness(moved, projectId).blockers.join()).toMatch(/1 not executed yet/);

    // New runs are recorded in UAT, even if another environment is asked for.
    const uatRun = ok(saveExecution(moved, execInput(caseId, { environmentId: 'env-dev', executedOn: TODAY }), TODAY));
    expect(uatRun.data.executions.find((e) => e.id === uatRun.id)!.environmentId).toBe('env-uat');

    const prod = ok(moveToNextEnvironment(uatRun.data, projectId, SIGN)).data;
    const final = envPosition(project(prod, projectId));
    expect(final).toMatchObject({ final: true, next: undefined });
    expect(final.current.name).toBe('Production');
    // Released: nothing is tested in production, and the dashboard keeps showing UAT.
    const prodProject = project(prod, projectId);
    expect(isReleased(prodProject)).toBe(true);
    expect(releaseMove(prodProject)).toMatchObject({ to: 'env-prod', confirmedBy: 'Dev lead' });
    expect(resultsEnvId(prodProject)).toBe('env-uat');
    expect(buildReport(prod, projectId).environment.name).toBe('UAT');
    expect(buildReport(prod, projectId).summary.passed).toBe(1);
    const prodRun = saveExecution(prod, execInput(caseId, { executedOn: TODAY }), TODAY);
    expect(prodRun.ok).toBe(false);
    if (!prodRun.ok) expect(prodRun.errors.testCaseId).toMatch(/no testing happens in production/);
    const prodBug = saveDefect(prod, defectInput(projectId, { environmentId: 'env-prod' }));
    expect(prodBug.ok).toBe(false);
    // Without an environment, a new defect is filed against the last tested one.
    expect(ok(saveDefect(prod, defectInput(projectId))).data.defects[0].environmentId).toBe('env-uat');
    const again = moveToNextEnvironment(prod, projectId, SIGN);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.errors.stage).toMatch(/Already released/);
  });

  it('ignores deprecated cases but is blocked by any open defect until it is retested and closed', () => {
    const { data, projectId, caseId } = projectWithCase();
    const withOld = ok(saveTestCase(data, caseInput(projectId, { caseId: 'TC-OLD', status: 'Deprecated' }))).data;
    const failed = ok(saveExecution(withOld, execInput(caseId, { status: 'Failed', actualResult: 'Error', executedOn: TODAY }), TODAY));
    const bug = ok(saveDefect(failed.data, defectInput(projectId, { testCaseId: caseId, executionId: failed.id, status: 'Ready for Retest' })));
    expect(bug.data.defects[0].environmentId).toBe('env-dev');

    const retested = pass(bug.data, caseId);
    const r = releaseReadiness(retested, projectId);
    expect(r).toMatchObject({ ready: false, inScope: 1, passed: 1 });
    expect(r.blockers).toEqual(['1 open defect to retest and close: BUG-001 (Ready for Retest)']);

    const closed = ok(closeRetestedDefects(retested, caseId)).data;
    expect(closed.defects[0].status).toBe('Closed');
    expect(releaseReadiness(closed, projectId).ready).toBe(true);
    expect(closeRetestedDefects(closed, caseId).ok).toBe(false);
  });

  it('rejects a defect assigned to an environment of another project', () => {
    const { data, projectId } = projectWithCase();
    const r = saveDefect(data, defectInput(projectId, { environmentId: 'env-nowhere' }));
    expect(r.ok).toBe(false);
  });
});

describe('retesting a defect', () => {
  const setup = (status: 'Ready for Retest' | 'Closed' = 'Ready for Retest') => {
    const { data, projectId, caseId } = projectWithCase();
    const failed = ok(saveExecution(data, execInput(caseId, { status: 'Failed', actualResult: 'Error', executedOn: '2026-12-01' }), TODAY));
    const bug = ok(saveDefect(failed.data, defectInput(projectId, { testCaseId: caseId, executionId: failed.id, status })));
    return { data: bug.data, projectId, caseId, defectId: bug.id };
  };

  it('a passing retest records a run in the current environment and closes the defect', () => {
    const { data, projectId, caseId, defectId } = setup();
    expect(fixedAndRetested(data.defects[0], data)).toBe(false);
    const r = ok(retestDefect(data, defectId, { status: 'Passed', remark: 'Fixed on build 2', executedOn: TODAY, tester: 'QA' }, TODAY)).data;
    const d = r.defects.find((x) => x.id === defectId)!;
    expect(d.status).toBe('Closed');
    expect(fixedAndRetested(d, r)).toBe(true);
    expect(r.executions.filter((e) => e.testCaseId === caseId).map((e) => e.status)).toEqual(['Failed', 'Passed']);
    expect(d.remarks).toEqual([{ text: 'Fixed on build 2', by: 'QA', at: expect.any(String), context: 'Retest passed in Dev' }]);
    expect(releaseReadiness(r, projectId).ready).toBe(true);
    expect(signOffDraft(r, projectId)).toBe('All 1 test case passed in Dev. Fixed and retested: BUG-001. No open defects.');
  });

  it('a failing retest needs an actual result and reopens the defect', () => {
    const { data, defectId } = setup();
    const missing = retestDefect(data, defectId, { status: 'Failed', remark: 'x', tester: 'QA', executedOn: TODAY }, TODAY);
    expect(missing.ok).toBe(false);
    const unsigned = retestDefect(data, defectId, { status: 'Passed', remark: ' ', tester: '', executedOn: TODAY }, TODAY);
    expect(unsigned.ok).toBe(false);
    if (!unsigned.ok) expect(unsigned.errors).toMatchObject({ remark: expect.any(String), tester: expect.any(String) });
    const r = ok(retestDefect(data, defectId, { status: 'Failed', remark: 'Still broken on build 2', tester: 'QA', actualResult: 'Still broken', executedOn: TODAY }, TODAY)).data;
    expect(r.defects[0].status).toBe('Reopened');
    expect(fixedAndRetested(r.defects[0], r)).toBe(false);
  });

  it('cannot retest once the project is released', () => {
    const { data, projectId, caseId, defectId } = setup();
    const closed = ok(retestDefect(data, defectId, { status: 'Passed', remark: 'ok', tester: 'QA', executedOn: TODAY }, TODAY)).data;
    const reopened = ok(saveDefect(closed, { ...closed.defects[0], status: 'Closed' })).data;
    let d = ok(moveToNextEnvironment(reopened, projectId, SIGN)).data;
    d = ok(moveToNextEnvironment(pass(d, caseId), projectId, SIGN)).data;
    const late = ok(saveDefect(d, defectInput(projectId, { bugId: 'BUG-9', status: 'Open' })));
    const r = retestDefect(late.data, late.id, { status: 'Passed', remark: 'ok', tester: 'QA', executedOn: TODAY }, TODAY);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.status).toMatch(/no testing happens in production/);
  });

  it('cannot retest a closed defect; an unlinked defect is closed without a run', () => {
    const closed = setup('Closed');
    expect(retestDefect(closed.data, closed.defectId, { status: 'Passed', remark: 'ok', tester: 'QA', executedOn: TODAY }, TODAY).ok).toBe(false);
    const { data, projectId } = projectWithCase();
    const bug = ok(saveDefect(data, defectInput(projectId, { status: 'Open' })));
    const r = ok(retestDefect(bug.data, bug.id, { status: 'Passed', remark: 'ok', tester: 'QA', executedOn: TODAY }, TODAY)).data;
    expect(r.defects[0].status).toBe('Closed');
    expect(r.executions).toHaveLength(0);
  });

  it('adds optional signed remarks to a defect', () => {
    const { data, defectId } = setup();
    expect(addDefectRemark(data, defectId, { text: 'Approved', by: ' ' }).ok).toBe(false);
    const r = ok(addDefectRemark(data, defectId, { text: ' Approved by PO ', by: 'Ama' })).data;
    expect(r.defects[0].remarks).toEqual([{ text: 'Approved by PO', by: 'Ama', at: expect.any(String) }]);
  });

  it('records who confirmed the move', () => {
    const { data, projectId, caseId } = projectWithCase();
    const moved = ok(moveToNextEnvironment(pass(data, caseId), projectId, { by: 'QA', confirmedBy: 'Dev lead', note: 'ok' })).data;
    expect(project(moved, projectId).stageHistory[0]).toMatchObject({ by: 'QA', confirmedBy: 'Dev lead', note: 'ok' });
  });
});

describe('bugs are separate per environment', () => {
  it('only the current environment’s open bugs block the move; older ones can’t be retested here', () => {
    const { data, projectId, caseId } = projectWithCase();
    const inUat = ok(moveToNextEnvironment(pass(data, caseId), projectId, SIGN)).data;
    // A bug filed against Dev afterwards (e.g. found in a Dev rerun) stays a Dev bug.
    const devBug = ok(saveDefect(inUat, defectInput(projectId, { bugId: 'BUG-DEV', environmentId: 'env-dev', status: 'Open' })));
    const uatPassed = pass(devBug.data, caseId);
    expect(releaseReadiness(uatPassed, projectId).ready).toBe(true);
    const retest = retestDefect(uatPassed, devBug.id, { status: 'Passed', remark: 'ok', tester: 'QA', executedOn: TODAY }, TODAY);
    expect(retest.ok).toBe(false);
    if (!retest.ok) expect(retest.errors.status).toMatch(/found in Dev/);

    const uatBug = ok(saveDefect(uatPassed, defectInput(projectId, { bugId: 'BUG-UAT', status: 'Open' })));
    expect(uatBug.data.defects.find((d) => d.bugId === 'BUG-UAT')!.environmentId).toBe('env-uat');
    expect(releaseReadiness(uatBug.data, projectId).blockers).toEqual(['1 open defect to retest and close: BUG-UAT (Open)']);
  });
});

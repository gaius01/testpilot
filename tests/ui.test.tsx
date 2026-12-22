import { StrictMode } from 'react';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../src/ui/App';
import { StoreProvider } from '../src/ui/store';
import { sampleData } from '../src/data/sample';
import { emptyData, type AppData } from '../src/domain/types';
import { STORAGE_KEY } from '../src/store/persistence';
import { projectWithCase } from './fixtures';
import { moveToNextEnvironment, saveDefect, saveExecution } from '../src/store/operations';

function renderApp(data: AppData = sampleData(), page = 'overview') {
  window.history.replaceState(null, '', `#/${page}`);
  const user = userEvent.setup();
  render(<StoreProvider initialData={data}><App /></StoreProvider>);
  return user;
}

const stat = (label: string) => screen.getByText(label, { selector: '.stat-label' }).parentElement!.querySelector('.stat-value')!.textContent;
const stored = (): AppData => JSON.parse(localStorage.getItem(STORAGE_KEY)!);

describe('Overview dashboard', () => {
  beforeEach(() => localStorage.clear());

  it('shows accurate metrics for the sample project', () => {
    renderApp();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ShopEase Web Store');
    expect(stat('Total test cases')).toBe('24');
    expect(stat('Passed')).toBe('15');
    expect(stat('Failed')).toBe('5');
    expect(stat('Blocked')).toBe('2');
    expect(stat('Not executed')).toBe('2');
    expect(stat('Pass rate')).toBe('68.2%');
    expect(stat('Defects raised')).toBe('7');
  });

  it('recalculates when filters change', async () => {
    const user = renderApp();
    await user.selectOptions(screen.getByLabelText('Module'), 'Checkout');
    expect(stat('Total test cases')).toBe('5');
    expect(stat('Failed')).toBe('2');
    expect(stat('Pass rate')).toBe('50%');
    await user.selectOptions(screen.getByLabelText('Execution status'), 'Not Executed');
    expect(stat('Total test cases')).toBe('1');
    await user.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(stat('Total test cases')).toBe('24');
  });

  it('guides the user when there are no projects', () => {
    renderApp(emptyData());
    expect(screen.getByRole('heading', { name: 'Welcome to TestPilot' })).toBeInTheDocument();
  });

  it('handles a project with no test cases', async () => {
    const user = renderApp(emptyData());
    await user.click(screen.getByRole('button', { name: 'Create your first project' }));
    await user.click(screen.getByRole('button', { name: 'Create project' }));
    expect(screen.getByText('Project name is required')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/Project name/), 'Mobile App 1.0');
    await user.click(screen.getByRole('button', { name: 'Create project' }));
    expect(screen.getByText('QA engineer is required')).toBeInTheDocument();
    await user.type(screen.getByLabelText(/QA engineer/), 'Ama Owusu');
    await user.click(screen.getByRole('button', { name: 'Create project' }));
    expect(screen.getByText('Ama Owusu')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Mobile App 1.0');
    expect(screen.getByText('This project has no test cases yet')).toBeInTheDocument();
  });
});

describe('Test case management', () => {
  beforeEach(() => localStorage.clear());

  it('validates required fields and rejects duplicate IDs', async () => {
    const user = renderApp(sampleData(), 'cases');
    await user.click(screen.getByRole('button', { name: '+ New test case' }));
    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: 'Create test case' }));
    expect(within(dialog).getByText('Test Case ID is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Test Scenario is required')).toBeInTheDocument();
    expect(within(dialog).getByText('Expected Result is required')).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/Module/), 'Checkout');
    // Leaving the Module field suggests an ID; overwrite it with a duplicate.
    await user.click(within(dialog).getByLabelText(/Test Case ID/));
    expect(within(dialog).getByLabelText(/Test Case ID/)).toHaveValue('TC-CHECKOUT-001');
    await user.clear(within(dialog).getByLabelText(/Test Case ID/));
    await user.type(within(dialog).getByLabelText(/Test Case ID/), 'tc-chk-001');
    await user.type(within(dialog).getByLabelText(/Feature/), 'Gift cards');
    await user.type(within(dialog).getByLabelText(/Test Scenario/), 'Redeem a gift card');
    await user.type(within(dialog).getByLabelText(/Test Steps/), '1. Apply card');
    await user.type(within(dialog).getByLabelText(/Expected Result/), 'Balance deducted');
    await user.click(within(dialog).getByRole('button', { name: 'Create test case' }));
    expect(within(dialog).getByText(/"tc-chk-001" already exists/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Suggest' }));
    expect(within(dialog).getByLabelText(/Test Case ID/)).toHaveValue('TC-CHECKOUT-001');
    await user.click(within(dialog).getByRole('button', { name: 'Create test case' }));
    expect(stored().testCases.some((t) => t.caseId === 'TC-CHECKOUT-001' && t.scenario === 'Redeem a gift card')).toBe(true);
  });

  it('edits a test case', async () => {
    const user = renderApp(sampleData(), 'cases');
    await user.click(screen.getByText('TC-AUTH-005'));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const scenario = screen.getByLabelText(/Test Scenario/);
    await user.clear(scenario);
    await user.type(scenario, 'Logout invalidates the session token');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(stored().testCases.find((t) => t.caseId === 'TC-AUTH-005')!.scenario).toBe('Logout invalidates the session token');
  });
});

describe('Execution and defect workflow', () => {
  beforeEach(() => localStorage.clear());

  it('requires a valid execution status and records results without altering the test case', async () => {
    const user = renderApp(sampleData(), 'execution');
    const before = sampleData().testCases.find((t) => t.caseId === 'TC-CART-004')!;
    await user.click(screen.getByRole('button', { name: /TC-CART-004/ }));
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    expect(screen.getByText('Execution status must be Passed, Failed or Blocked')).toBeInTheDocument();

    await user.click(screen.getByLabelText('Blocked'));
    expect(screen.queryByText('Execution status must be Passed, Failed or Blocked')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Blocked')).toBeChecked();
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    expect(screen.getByText(/Actual Result is required when a test is Blocked/)).toBeInTheDocument();
    expect(screen.getByText(/Explain what is blocking/)).toBeInTheDocument();

    await user.click(screen.getByLabelText('Passed'));
    expect(screen.queryByText(/Actual Result is required when a test is Blocked/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Explain what is blocking/)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/Actual Result/), 'Items still in basket');
    await user.click(screen.getByRole('button', { name: 'Save result' }));
    const data = stored();
    const tc = data.testCases.find((t) => t.caseId === 'TC-CART-004')!;
    expect(tc).toEqual(before);
    expect(data.executions.filter((e) => e.testCaseId === tc.id).map((e) => e.status)).toEqual(['Passed']);
    expect(screen.getByLabelText('Passed')).toBeChecked();

    // Switching away and reopening keeps the saved status visibly selected (and reflects other cases too).
    await user.click(screen.getByRole('button', { name: /TC-AUTH-003/ }));
    expect(screen.getByLabelText('Failed')).toBeChecked();
    await user.click(screen.getByRole('button', { name: /TC-PAY-003/ }));
    expect(screen.getByLabelText('Blocked')).toBeChecked();
    await user.click(screen.getByRole('button', { name: /TC-CART-004/ }));
    expect(screen.getByLabelText('Passed')).toBeChecked();
  });

  it('raises a defect linked to a failed execution', async () => {
    const user = renderApp(sampleData(), 'execution');
    await user.click(screen.getByRole('button', { name: /TC-CHK-005/ }));
    await user.click(screen.getByLabelText('Failed'));
    await user.type(screen.getByLabelText(/Actual Result/), 'Total did not include delivery');
    await user.click(screen.getByRole('button', { name: 'Save result' }));

    await user.click(screen.getByRole('button', { name: 'Raise defect' }));
    const dialog = screen.getByRole('dialog', { name: 'Raise defect' });
    expect(within(dialog).getByLabelText(/Bug ID/)).toHaveValue('BUG-008');
    expect(within(dialog).getByLabelText(/Actual result/)).toHaveValue('Total did not include delivery');
    expect(within(dialog).getByLabelText(/Module/)).toHaveValue('Checkout');
    await user.click(within(dialog).getByRole('button', { name: 'Raise defect' }));
    expect(within(dialog).getByText('Environment is required')).toBeInTheDocument();
    await user.type(within(dialog).getByLabelText(/Environment/), 'STAGING rc2');
    await user.click(within(dialog).getByRole('button', { name: 'Raise defect' }));

    const data = stored();
    const tc = data.testCases.find((t) => t.caseId === 'TC-CHK-005')!;
    const run = data.executions.find((e) => e.testCaseId === tc.id)!;
    const bug = data.defects.find((d) => d.bugId === 'BUG-008')!;
    expect(bug).toMatchObject({ testCaseId: tc.id, executionId: run.id, status: 'New', module: 'Checkout' });
    expect(screen.getByText('BUG-008')).toBeInTheDocument();
  });
});

describe('Defects and reports pages', () => {
  beforeEach(() => localStorage.clear());

  it('filters defects by severity', async () => {
    const user = renderApp(sampleData(), 'defects');
    await user.selectOptions(screen.getByLabelText('Severity'), 'Critical');
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((r) => r.querySelector('td')!.firstChild!.textContent)).toEqual(['BUG-001', 'BUG-006']);
    expect(within(rows[1]).getByRole('link', { name: 'SHOP-142 ↗' })).toHaveAttribute('href', 'https://jira.example.com/browse/SHOP-142');
  });

  it('shows the execution summary and history', () => {
    renderApp(sampleData(), 'reports');
    expect(screen.getByRole('heading', { name: 'Execution summary' })).toBeInTheDocument();
    expect(screen.getByText('68.2%')).toBeInTheDocument();
    const history = screen.getByRole('heading', { name: 'Execution history' }).parentElement!;
    expect(within(history).getAllByRole('row')).toHaveLength(sampleData().executions.length + 1);
  });
});

describe('Importing test cases and bug reports', () => {
  beforeEach(() => localStorage.clear());

  it('creates a new project from pasted AI output, then the cases can be edited', async () => {
    const user = renderApp(emptyData());
    await user.click(screen.getByRole('button', { name: 'Import test cases from a file / AI' }));
    const reply = 'Here you go:\n```json\n' + JSON.stringify([
      { 'Test Case ID': 'TC-CART-001', Module: 'Cart', Feature: 'Add item', 'Test Scenario': 'Add one item', 'Test Steps': ['Open product', 'Click Add'], 'Expected Result': 'Badge shows 1', Priority: 'High', 'Test Type': 'Functional', Status: 'Ready' },
      { Module: 'Cart', Feature: 'Remove item', 'Test Scenario': 'Remove the only item', 'Test Steps': '1. Click Remove', 'Expected Result': 'Cart is empty', Priority: 'Medium', 'Test Type': 'UI' },
      { 'Test Case ID': 'TC-CART-009', Module: 'Cart', 'Test Scenario': 'No steps', 'Expected Result': 'x' },
    ]) + '\n```';
    await user.click(screen.getByLabelText('Paste test cases'));
    await user.paste(reply);
    await user.click(screen.getByRole('button', { name: 'Read pasted text' }));

    expect(screen.getByText('2 ready to import')).toBeInTheDocument();
    expect(screen.getByText('1 with problems (will be skipped)')).toBeInTheDocument();
    expect(screen.getByText('Test Steps is required')).toBeInTheDocument();
    const importBtn = screen.getByRole('button', { name: 'Import 2 test cases' });
    expect(importBtn).toBeDisabled();
    await user.type(screen.getByLabelText('New project name'), 'Shop Cart');
    expect(importBtn).toBeDisabled();
    await user.type(screen.getByLabelText('QA engineer'), 'Ama Owusu');
    await user.click(importBtn);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Test Cases');
    const data = stored();
    expect(data.projects.map((p) => [p.name, p.qaEngineer])).toEqual([['Shop Cart', 'Ama Owusu']]);
    expect(data.testCases.map((t) => t.caseId).sort()).toEqual(['TC-CART-001', 'TC-CART-002']);

    await user.click(screen.getByText('Add one item'));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const scenario = screen.getByLabelText(/Test Scenario/);
    await user.clear(scenario);
    await user.type(scenario, 'Add one item to an empty cart');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(stored().testCases.find((t) => t.caseId === 'TC-CART-001')!.scenario).toBe('Add one item to an empty cart');
  });

  it('removes a row from the preview before importing into the current project', async () => {
    const user = renderApp(sampleData(), 'cases');
    const before = stored().testCases.length;
    await user.click(screen.getByRole('button', { name: 'Import from file / AI' }));
    await user.click(screen.getByLabelText('Paste test cases'));
    await user.paste('Module,Feature,Scenario,Steps,Expected\nSearch,Filters,Filter by price,1. Set range,Only matching items\nSearch,Filters,Filter by brand,1. Pick brand,Only that brand\n');
    await user.click(screen.getByRole('button', { name: 'Read pasted text' }));
    await user.click(screen.getByRole('button', { name: 'Remove row 3' }));
    await user.click(screen.getByRole('button', { name: 'Import 1 test case' }));
    const after = stored().testCases;
    expect(after.length).toBe(before + 1);
    expect(after.some((t) => t.scenario === 'Filter by price')).toBe(true);
    expect(after.some((t) => t.scenario === 'Filter by brand')).toBe(false);
  });

  it('opens a styled bug report for a defect and can go to edit it', async () => {
    const user = renderApp(sampleData(), 'defects');
    await user.click(screen.getByText('BUG-001'));
    await user.click(screen.getByRole('button', { name: 'Bug report / PDF' }));
    const frame = await screen.findByTitle('Bug report preview');
    expect(frame.getAttribute('srcdoc')).toContain('BUG-001');
    expect(screen.getByRole('button', { name: 'Save as PDF' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Edit details' }));
    expect(screen.getByRole('dialog', { name: 'Edit BUG-001' })).toBeInTheDocument();
  });
});

describe('Release pipeline', () => {
  beforeEach(() => localStorage.clear());

  it('blocks the move until everything passes, then moves the project to UAT', async () => {
    const { data, projectId } = projectWithCase();
    const user = renderApp(data);
    const move = screen.getByRole('button', { name: 'Move to UAT →' });
    expect(move).toBeDisabled();
    expect(within(screen.getByRole('list', { name: 'Blockers' })).getByText(/1 not executed yet: TC-001/)).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /Test Execution/ }));
    expect(screen.getByText('Dev', { selector: '.env-tag' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /TC-001/ }));
    await user.click(screen.getByLabelText('Passed'));
    await user.click(screen.getByRole('button', { name: 'Save result' }));

    await user.click(screen.getByRole('link', { name: /Overview/ }));
    expect(screen.getByText('✓ Ready to move to UAT.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Move to UAT →' }));
    const dialog = screen.getByRole('dialog', { name: 'Move to UAT' });
    const summary = within(dialog).getByLabelText(/Sign-off summary/);
    expect(summary).toHaveValue('All 1 test case passed in Dev. No open defects.');
    await user.clear(summary);
    await user.click(within(dialog).getByRole('button', { name: 'Move to UAT' }));
    expect(within(dialog).getByText(/Add a sign-off summary/)).toBeInTheDocument();
    await user.type(summary, 'Developer deployed build 1.0.1');
    expect(within(dialog).getByLabelText(/Approved by \(QA engineer\)/)).toHaveValue('QA');
    await user.type(within(dialog).getByLabelText(/Moved by \(developer\)/), 'A. Mensah');
    await user.click(within(dialog).getByRole('button', { name: 'Move to UAT' }));

    const p = stored().projects.find((x) => x.id === projectId)!;
    expect(p.currentEnvId).toBe('env-uat');
    expect(p.stageHistory[0]).toMatchObject({ note: 'Developer deployed build 1.0.1', by: 'A. Mensah', confirmedBy: 'QA' });
    // The timeline shows when Dev was entered and left, and who moved / approved it.
    const timeline = document.querySelector<HTMLElement>('table.timeline')!;
    expect(within(timeline).getByText('A. Mensah')).toBeInTheDocument();
    expect(within(timeline).getAllByText('QA').length).toBeGreaterThan(0);
    expect(within(timeline).getByText(/so far/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Move to Production →' })).toBeDisabled();
    expect(screen.getByText(/1 not executed yet/)).toBeInTheDocument();
  });
});

describe('Retesting a bug from the Defects page', () => {
  beforeEach(() => localStorage.clear());

  it('passes the retest, tags the bug and case as fixed, then offers the move with a summary', async () => {
    const { data, projectId, caseId } = projectWithCase();
    const failed = saveExecution(data, { testCaseId: caseId, status: 'Failed', actualResult: 'Error 500', notes: '', tester: 'QA', executedOn: '2026-12-01' }, '2026-12-21');
    if (!failed.ok) throw new Error('setup');
    const bug = saveDefect(failed.data, { projectId, testCaseId: caseId, executionId: failed.id, bugId: 'BUG-001', title: 'Login error', description: '', module: 'Login', preconditions: '', stepsToReproduce: '1. Log in', expectedResult: 'Dashboard', actualResult: 'Error 500', severity: 'Major', priority: 'High', environment: 'Chrome', status: 'Ready for Retest' });
    if (!bug.ok) throw new Error('setup');

    const user = renderApp(bug.data, 'defects');
    expect(screen.queryByRole('button', { name: 'Move to UAT →' })).not.toBeInTheDocument();
    await user.click(screen.getByText('BUG-001'));
    await user.click(screen.getByRole('button', { name: 'Retest' }));
    const dialog = screen.getByRole('dialog', { name: 'Retest BUG-001' });
    await user.click(within(dialog).getByRole('button', { name: 'Save retest' }));
    expect(within(dialog).getByText('Choose Passed or Failed')).toBeInTheDocument();
    await user.click(within(dialog).getByLabelText(/Passed – bug is fixed/));
    await user.click(within(dialog).getByRole('button', { name: 'Save retest' }));
    expect(within(dialog).getByText(/A remark is required/)).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Retested by/)).toHaveValue('QA');
    await user.type(within(dialog).getByLabelText(/^Remark/), 'Retested on build 1.0.2: login works.');
    await user.click(within(dialog).getByRole('button', { name: 'Save retest' }));

    const saved = stored();
    expect(saved.defects[0].status).toBe('Closed');
    const runs = saved.executions.filter((e) => e.testCaseId === caseId);
    expect(runs.map((r) => r.status)).toEqual(['Failed', 'Passed']);
    expect(runs[1]).toMatchObject({ environmentId: 'env-dev', notes: 'Retest of BUG-001' });
    expect(screen.getAllByText('✓ Fixed & retested').length).toBeGreaterThan(0);
    expect(saved.defects[0].remarks[0]).toMatchObject({ text: 'Retested on build 1.0.2: login works.', by: 'QA', context: 'Retest passed in Dev' });
    expect(screen.getByText('Retested on build 1.0.2: login works.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Close' }));
    await user.click(screen.getByRole('button', { name: 'Move to UAT →' }));
    const move = screen.getByRole('dialog', { name: 'Move to UAT' });
    expect(within(move).getByLabelText(/Sign-off summary/)).toHaveValue('All 1 test case passed in Dev. Fixed and retested: BUG-001. No open defects.');
    expect(within(move).getByLabelText(/Approved by/)).toHaveValue('QA');
    await user.click(within(move).getByRole('button', { name: 'Move to UAT' }));
    expect(within(move).getByText('Enter the developer who moved it')).toBeInTheDocument();
    await user.type(within(move).getByLabelText(/Moved by/), 'Dev lead');
    await user.click(within(move).getByRole('button', { name: 'Move to UAT' }));
    expect(stored().projects[0].currentEnvId).toBe('env-uat');

    // UAT starts clean: the Dev bug's tag shows only when looking back at Dev.
    await user.click(screen.getByRole('link', { name: /Test Cases/ }));
    expect(screen.queryByText('✓ Bug fixed: BUG-001')).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Viewing results from'), 'env-dev');
    expect(screen.getByText('✓ Bug fixed: BUG-001')).toBeInTheDocument();
  });
});

describe('Activity log', () => {
  beforeEach(() => localStorage.clear());

  it('records changes with time and actor, read-only, and shows a record history', async () => {
    const { data } = projectWithCase();
    const user = renderApp(data, 'cases');
    await user.click(screen.getByText('Valid credentials'));
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    await user.selectOptions(within(screen.getByRole('dialog')).getByLabelText(/Priority/), 'Low');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await user.click(screen.getByRole('link', { name: /Activity log/ }));
    expect(screen.getByText(/Read-only/)).toBeInTheDocument();
    expect(await screen.findByText('Updated test case TC-001')).toBeInTheDocument();
    expect(screen.getByText('Priority: High → Low')).toBeInTheDocument();
    expect(screen.getByText('This browser')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete/i })).not.toBeInTheDocument();
  });
});

describe('Looking back at an earlier environment', () => {
  beforeEach(() => localStorage.clear());

  it('switches every page to Dev results after the project moved to UAT, read-only', async () => {
    const { data, projectId, caseId } = projectWithCase();
    const passed = saveExecution(data, { testCaseId: caseId, status: 'Passed', actualResult: '', notes: '', tester: 'QA', executedOn: '2026-12-01' }, '2026-12-21');
    if (!passed.ok) throw new Error('setup');
    const moved = moveToNextEnvironment(passed.data, projectId, { by: 'Kofi', confirmedBy: 'QA', note: 'ok' });
    if (!moved.ok) throw new Error('setup');
    const user = renderApp(moved.data, 'cases');

    expect(screen.getByRole('columnheader', { name: 'Last result (UAT)' })).toBeInTheDocument();
    expect(screen.getByText('Not Executed', { selector: '.badge' })).toBeInTheDocument();

    await user.selectOptions(screen.getByLabelText('Viewing results from'), 'env-dev');
    expect(screen.getByText(/Looking back at Dev/)).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Last result (Dev)' })).toBeInTheDocument();
    expect(screen.getByText('Passed', { selector: '.badge' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /Test Execution/ }));
    await user.click(screen.getByRole('button', { name: /TC-001/ }));
    expect(screen.getByText(/results are read-only here/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save result' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: /Reports/ }));
    expect(screen.getByText('Dev', { selector: '.env-tag' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Back to UAT' }));
    expect(screen.queryByText(/Looking back at Dev/)).not.toBeInTheDocument();
    expect(screen.getByText('UAT', { selector: '.env-tag' })).toBeInTheDocument();
  });
});

describe('Defects per environment', () => {
  beforeEach(() => localStorage.clear());

  it('shows the viewed environment’s bugs by default, with an all-environments option', async () => {
    const { data, projectId, caseId } = projectWithCase();
    const passed = saveExecution(data, { testCaseId: caseId, status: 'Passed', actualResult: '', notes: '', tester: 'QA', executedOn: '2026-12-01' }, '2026-12-21');
    if (!passed.ok) throw new Error('setup');
    const devBug = saveDefect(passed.data, { projectId, bugId: 'BUG-DEV', title: 'Dev bug', description: '', module: 'Login', preconditions: '', stepsToReproduce: 's', expectedResult: 'e', actualResult: 'a', severity: 'Minor', priority: 'Low', environment: 'x', status: 'Closed' });
    if (!devBug.ok) throw new Error('setup');
    const moved = moveToNextEnvironment(devBug.data, projectId, { by: 'Kofi', confirmedBy: 'QA', note: 'ok' });
    if (!moved.ok) throw new Error('setup');
    const user = renderApp(moved.data, 'defects');
    expect(screen.getByText('No defects match these filters')).toBeInTheDocument();
    expect(screen.getByText(/0 defects found in/)).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Found in'), '*');
    expect(screen.getByText('BUG-DEV')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Viewing results from'), 'env-dev');
    await user.selectOptions(screen.getByLabelText('Found in'), 'env-dev');
    expect(screen.getByText('BUG-DEV')).toBeInTheDocument();
  });
});

describe('Requirements and DeepSeek generation', () => {
  beforeEach(() => localStorage.clear());

  const fakeAi = (reply: string) => {
    const prompts: string[] = [];
    let hasKey = true;
    const ai = {
      status: async () => ({ hasKey, hint: hasKey ? 'sk-…wxyz' : '' }),
      saveKey: async () => { hasKey = true; return { hasKey, hint: 'sk-…wxyz' }; },
      removeKey: async () => { hasKey = false; return { hasKey, hint: '' }; },
      generate: async (prompt: string, opts?: { onProgress?: (p: { text: string }) => void }) => {
        prompts.push(prompt);
        // Arrives in two pieces, like DeepSeek's stream.
        opts?.onProgress?.({ text: reply.slice(0, Math.floor(reply.length / 2)) });
        await new Promise((r) => setTimeout(r, 0));
        opts?.onProgress?.({ text: reply });
        return { content: reply, finishReason: 'stop', usage: { promptTokens: 1, completionTokens: 1 } };
      },
    };
    return { ai, prompts };
  };

  it('adds a PRD with a ticket link, generates cases for it and adds them linked as Draft', async () => {
    const reply = JSON.stringify({ testCases: [
      { 'Test Case ID': 'TC-CHK-001', Module: 'Checkout', Feature: 'Gift wrap', 'Test Scenario': 'Add gift wrap', 'Test Steps': '1. Tick "Gift wrap"', 'Expected Result': '£2.50 is added', Priority: 'High', 'Test Type': 'Functional', Status: 'Draft' },
      { Module: 'Checkout', Feature: 'Gift wrap', 'Test Scenario': 'Remove gift wrap', 'Test Steps': '1. Untick "Gift wrap"', 'Expected Result': 'Charge removed', Priority: 'Medium', 'Test Type': 'Negative', Status: 'Draft' },
    ] });
    const { ai, prompts } = fakeAi(reply);
    window.history.replaceState(null, '', '#/requirements');
    const user = userEvent.setup();
    // StrictMode, as in development: it mounts dialogs twice, which once made the reply get dropped.
    render(<StrictMode><StoreProvider initialData={sampleData()} ai={ai}><App /></StoreProvider></StrictMode>);

    expect(await screen.findByText('sk-…wxyz')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ Add PRD' }));
    const form = screen.getByRole('dialog', { name: 'Add PRD' });
    await user.type(within(form).getByLabelText(/Title/), 'Checkout – Gift wrap');
    await user.type(within(form).getByLabelText(/Ticket link/), 'https://jira.example.com/browse/SHOP-200');
    await user.type(within(form).getByLabelText(/Requirements text/), 'Shoppers can add gift wrap for £2.50.');
    await user.click(within(form).getByRole('button', { name: 'Add PRD' }));
    const row = screen.getByRole('button', { name: 'Checkout – Gift wrap' }).closest('tr')!;
    expect(within(row).getByRole('link', { name: /SHOP-200/ })).toHaveAttribute('href', 'https://jira.example.com/browse/SHOP-200');

    await user.click(within(row).getByRole('button', { name: /Generate/ }));
    const dialog = screen.getByRole('dialog', { name: /Generate test cases/ });
    await user.click(within(dialog).getByRole('button', { name: 'Generate with DeepSeek' }));
    const review = await screen.findByRole('dialog', { name: /Review/ });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('Shoppers can add gift wrap for £2.50.');
    expect(prompts[0]).not.toContain('Only one code can be applied per order');
    // The AI's ID clashed with an existing case: TestPilot numbers them itself.
    expect(within(review).queryByRole('radiogroup')).not.toBeInTheDocument();
    await user.click(within(review).getByRole('button', { name: 'Next → add 2 test cases' }));

    const data = stored();
    const prd = data.prds.find((p) => p.title === 'Checkout – Gift wrap')!;
    const added = data.testCases.filter((t) => t.prdId === prd.id);
    expect(added.map((t) => t.scenario)).toEqual(['Add gift wrap', 'Remove gift wrap']);
    expect(added.every((t) => t.status === 'Draft' && t.caseId !== 'TC-CHK-001')).toBe(true);
    // Next goes to the Overview, ready to start testing.
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('ShopEase');
    expect(screen.getByRole('link', { name: /Overview/ })).toHaveAttribute('aria-current', 'page');
  });

  it('explains that generation needs sign-in in browser-only mode', async () => {
    renderApp(sampleData(), 'requirements');
    expect(screen.getByText(/needs you to be signed in/)).toBeInTheDocument();
    await userEvent.setup().click(screen.getByRole('button', { name: /Generate/ }));
    expect(screen.getByRole('button', { name: 'Generate with DeepSeek' })).toBeDisabled();
  });

  it('generating is optional: cases can be written or uploaded for a PRD too', async () => {
    const user = renderApp(sampleData(), 'requirements');
    const row = screen.getByRole('button', { name: 'Checkout – Promo codes' }).closest('tr')!;

    await user.click(within(row).getByRole('button', { name: /Write/ }));
    const form = screen.getByRole('dialog', { name: 'New test case' });
    expect(within(form).getByLabelText('PRD')).toHaveValue('prd-promo-codes');
    await user.type(within(form).getByLabelText(/Module/), 'Checkout');
    await user.type(within(form).getByLabelText(/Test Case ID/), 'TC-CHK-100');
    await user.type(within(form).getByLabelText(/Feature/), 'Promo Codes');
    await user.type(within(form).getByLabelText(/Test Scenario/), 'Code is not case-sensitive');
    await user.type(within(form).getByLabelText(/Test Steps/), '1. Enter save10');
    await user.type(within(form).getByLabelText(/Expected Result/), 'SAVE10 discount applied');
    await user.click(within(form).getByRole('button', { name: 'Create test case' }));
    expect(screen.getByRole('dialog', { name: 'Checkout – Promo codes' })).toHaveTextContent('Test cases for this PRD (3)');
    await user.click(screen.getByRole('button', { name: 'Close' }));

    await user.click(within(row).getByRole('button', { name: /Upload/ }));
    const dialog = screen.getByRole('dialog', { name: 'Import test cases' });
    await user.type(within(dialog).getByLabelText('Paste test cases'), 'Module,Test Scenario,Test Steps,Expected Result\nCheckout,Remove a code,1. Click Remove,Full price shown');
    await user.click(within(dialog).getByRole('button', { name: 'Read pasted text' }));
    await user.click(screen.getByRole('button', { name: 'Import 1 test case' }));
    const linked = stored().testCases.filter((t) => t.prdId === 'prd-promo-codes').map((t) => t.scenario);
    expect(linked).toEqual(expect.arrayContaining(['Code is not case-sensitive', 'Remove a code']));
    expect(linked).toHaveLength(4);
  });
});

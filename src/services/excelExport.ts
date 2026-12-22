import ExcelJS from 'exceljs';
import { buildReport, type ReportModel } from '../domain/report';
import type { AppData, RunStatus } from '../domain/types';

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// Column headings are exported so automated tests can assert the exact layout.
export const TEST_CASE_HEADERS = [
  'Test Case ID', 'Module', 'Feature', 'Test Scenario', 'Preconditions', 'Test Steps', 'Test Data',
  'Expected Result', 'Priority', 'Test Type', 'Status',
] as const;

export const RESULT_HEADERS = [
  'Test Case ID', 'Module', 'Feature', 'Test Scenario', 'Priority', 'Test Type', 'Expected Result',
  'Execution Status', 'Actual Result', 'Tester', 'Executed On', 'Tester Notes', 'Runs', 'Linked Defects',
] as const;

export const HISTORY_HEADERS = [
  'Executed On', 'Test Case ID', 'Test Scenario', 'Execution Status', 'Actual Result', 'Tester',
  'Tester Notes', 'Evidence', 'Recorded At', 'Last Updated',
] as const;

export const DEFECT_HEADERS = [
  'Bug ID', 'Defect Title', 'Description', 'Module', 'Preconditions', 'Steps to Reproduce',
  'Expected Result', 'Actual Result', 'Severity', 'Priority', 'Environment', 'Evidence', 'Defect Status',
  'Linked Test Case', 'Ticket', 'Raised On',
] as const;

const STATUS_FILL: Record<RunStatus, string> = {
  Passed: 'FFD1FAE5',
  Failed: 'FFFEE2E2',
  Blocked: 'FFFEF3C7',
  'Not Executed': 'FFE5E7EB',
};

function addTable(wb: ExcelJS.Workbook, name: string, headers: readonly string[], rows: (string | number)[][], widths?: number[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.addRow([...headers]);
  for (const r of rows) ws.addRow(r);
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A5F' } };
  head.alignment = { vertical: 'middle' };
  headers.forEach((h, i) => {
    ws.getColumn(i + 1).width = widths?.[i] ?? Math.min(Math.max(h.length + 4, 14), 50);
  });
  ws.eachRow((row, n) => {
    if (n > 1) row.alignment = { vertical: 'top', wrapText: true };
  });
  if (rows.length) ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } };
  return ws;
}

function colourStatus(ws: ExcelJS.Worksheet, col: number) {
  ws.eachRow((row, n) => {
    if (n === 1) return;
    const cell = row.getCell(col);
    const argb = STATUS_FILL[cell.value as RunStatus];
    if (argb) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } };
  });
}

function newWorkbook() {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TestPilot';
  wb.created = new Date();
  return wb;
}

function addTestCasesSheet(wb: ExcelJS.Workbook, r: ReportModel) {
  const rows = r.allCases.map((c) => [
    c.caseId, c.module, c.feature, c.scenario, c.preconditions, c.steps, c.testData, c.expectedResult,
    c.priority, c.type, c.status,
  ]);
  addTable(wb, 'Test Cases', TEST_CASE_HEADERS, rows, [16, 18, 18, 40, 30, 45, 28, 45, 10, 13, 12]);
}

function addSummarySheet(wb: ExcelJS.Workbook, r: ReportModel) {
  const s = r.summary;
  const ws = wb.addWorksheet('Summary');
  ws.columns = [{ width: 34 }, { width: 16 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 12 }];
  ws.addRow(['Test Execution Summary']).font = { bold: true, size: 14 };
  ws.addRow(['Project', r.project.name]);
  ws.addRow(['Environment', r.environment.name]);
  ws.addRow(['QA engineer', r.project.qaEngineer]);
  ws.addRow(['Generated', r.generatedAt.slice(0, 16).replace('T', ' ') + ' UTC']);
  ws.addRow([]);
  const metrics: [string, number | string][] = [
    ['Total test cases (in scope)', s.total],
    ['Executed', s.executed],
    ['Passed', s.passed],
    ['Failed', s.failed],
    ['Blocked', s.blocked],
    ['Not Executed', s.notExecuted],
    ['Execution progress (%)', s.progress],
    ['Pass rate – passed / executed (%)', s.passRate],
    ['Deprecated cases (excluded)', s.deprecated],
    ['Defects raised', s.defects],
    ['Open defects', s.openDefects],
    ['Critical defects', s.severity.Critical],
    ['Major defects', s.severity.Major],
    ['Minor defects', s.severity.Minor],
    ['Trivial defects', s.severity.Trivial],
  ];
  ws.addRow(['Metric', 'Value']).font = { bold: true };
  for (const m of metrics) ws.addRow(m);
  ws.addRow([]);
  ws.addRow(['Module', 'Total', 'Passed', 'Failed', 'Blocked', 'Not Executed', 'Pass rate (%)']).font = { bold: true };
  for (const m of r.byModule) ws.addRow([m.key, m.total, m.passed, m.failed, m.blocked, m.notExecuted, m.passRate]);
}

function addResultsSheet(wb: ExcelJS.Workbook, r: ReportModel) {
  const rows = r.results.map((x) => [
    x.testCase.caseId, x.testCase.module, x.testCase.feature, x.testCase.scenario, x.testCase.priority,
    x.testCase.type, x.testCase.expectedResult, x.status, x.latest?.actualResult ?? '', x.latest?.tester ?? '',
    x.latest?.executedOn ?? '', x.latest?.notes ?? '', x.runCount, x.defects.map((d) => d.bugId).join(', '),
  ]);
  const ws = addTable(wb, 'Execution Results', RESULT_HEADERS, rows, [16, 18, 18, 40, 10, 13, 40, 16, 40, 14, 12, 35, 7, 16]);
  colourStatus(ws, RESULT_HEADERS.indexOf('Execution Status') + 1);
}

function addHistorySheet(wb: ExcelJS.Workbook, r: ReportModel) {
  const rows = r.history.map(({ execution: e, testCase: tc }) => [
    e.executedOn, tc?.caseId ?? '(deleted)', tc?.scenario ?? '', e.status, e.actualResult, e.tester, e.notes,
    e.evidence?.name ?? '', e.recordedAt, e.updatedAt,
  ]);
  const ws = addTable(wb, 'Execution History', HISTORY_HEADERS, rows, [12, 16, 40, 16, 40, 14, 35, 20, 22, 22]);
  colourStatus(ws, HISTORY_HEADERS.indexOf('Execution Status') + 1);
}

function addDefectsSheet(wb: ExcelJS.Workbook, r: ReportModel, data: AppData) {
  const caseId = (id?: string) => (id ? data.testCases.find((t) => t.id === id)?.caseId ?? '' : '');
  const rows = r.defects.map((d) => [
    d.bugId, d.title, d.description, d.module, d.preconditions, d.stepsToReproduce, d.expectedResult,
    d.actualResult, d.severity, d.priority, d.environment, d.evidence?.name ?? '', d.status, caseId(d.testCaseId),
    d.ticketUrl, d.createdAt.slice(0, 10),
  ]);
  addTable(wb, 'Defects', DEFECT_HEADERS, rows, [10, 40, 40, 18, 25, 40, 35, 35, 10, 10, 30, 18, 15, 16, 30, 12]);
}

/** Workbook with the project's test case definitions. */
export function buildTestCasesWorkbook(data: AppData, projectId: string, now?: Date): ExcelJS.Workbook {
  const wb = newWorkbook();
  addTestCasesSheet(wb, buildReport(data, projectId, now));
  return wb;
}

/** Workbook with summary, latest result per case, full run history and defects. */
export function buildExecutionWorkbook(data: AppData, projectId: string, now?: Date, envId?: string): ExcelJS.Workbook {
  const r = buildReport(data, projectId, now, envId);
  const wb = newWorkbook();
  addSummarySheet(wb, r);
  addResultsSheet(wb, r);
  addHistorySheet(wb, r);
  addDefectsSheet(wb, r, data);
  return wb;
}

export async function workbookToBytes(wb: ExcelJS.Workbook): Promise<Uint8Array> {
  return new Uint8Array(await wb.xlsx.writeBuffer());
}

export function safeFileName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'project';
}

// @vitest-environment node
import ExcelJS from 'exceljs';
import { describe, expect, it } from 'vitest';
import { sampleData, SAMPLE_PROJECT_ID } from '../src/data/sample';
import { buildReport, textSummary } from '../src/domain/report';
import {
  DEFECT_HEADERS, HISTORY_HEADERS, RESULT_HEADERS, TEST_CASE_HEADERS,
  buildExecutionWorkbook, buildTestCasesWorkbook, safeFileName, workbookToBytes,
} from '../src/services/excelExport';
import { TEST_CASE_CSV_HEADERS, buildTestCasesCsv, testCasesToCsv } from '../src/services/csvExport';
import { parseDelimited, prepareImport, rowsFromTable } from '../src/domain/importCases';
import { escapeHtml, generateHtmlReport } from '../src/services/htmlReport';
import { emptyData } from '../src/domain/types';
import { saveProject } from '../src/store/operations';
import { ok } from './fixtures';

const NOW = new Date('2026-12-21T10:00:00Z');

async function roundTrip(wb: ExcelJS.Workbook) {
  const bytes = await workbookToBytes(wb);
  expect(bytes.byteLength).toBeGreaterThan(1000);
  const back = new ExcelJS.Workbook();
  await back.xlsx.load(bytes.buffer as ArrayBuffer);
  return back;
}

function rowsOf(ws: ExcelJS.Worksheet): string[][] {
  const out: string[][] = [];
  ws.eachRow((row) => out.push((row.values as unknown[]).slice(1).map((v) => (v == null ? '' : String(v)))));
  return out;
}

describe('Excel export – test cases', () => {
  it('has the exact column headings and one row per test case', async () => {
    const d = sampleData();
    const wb = await roundTrip(buildTestCasesWorkbook(d, SAMPLE_PROJECT_ID, NOW));
    const ws = wb.getWorksheet('Test Cases')!;
    const rows = rowsOf(ws);
    expect(rows[0]).toEqual([...TEST_CASE_HEADERS]);
    expect(rows).toHaveLength(d.testCases.length + 1);
    const auth3 = d.testCases.find((t) => t.caseId === 'TC-AUTH-003')!;
    const row = rows.find((r) => r[0] === 'TC-AUTH-003')!;
    expect(row).toEqual([
      auth3.caseId, auth3.module, auth3.feature, auth3.scenario, auth3.preconditions, auth3.steps, auth3.testData,
      auth3.expectedResult, auth3.priority, auth3.type, auth3.status,
    ]);
  });

  it('exports an empty project with headings only', async () => {
    const p = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'Empty' }));
    const ws = (await roundTrip(buildTestCasesWorkbook(p.data, p.id))).getWorksheet('Test Cases')!;
    expect(rowsOf(ws)).toEqual([[...TEST_CASE_HEADERS]]);
  });
});

describe('CSV export – test cases', () => {
  it('uses a UTF-8 BOM, exact headings matching Excel, and round-trips through the importer', () => {
    const d = sampleData();
    const csv = buildTestCasesCsv(d, SAMPLE_PROJECT_ID);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    const table = parseDelimited(csv);
    expect(table[0]).toEqual([...TEST_CASE_CSV_HEADERS]);
    expect(TEST_CASE_CSV_HEADERS).toEqual([...TEST_CASE_HEADERS]);
    expect(table).toHaveLength(d.testCases.length + 1);

    const auth3 = d.testCases.find((t) => t.caseId === 'TC-AUTH-003')!;
    const row = table.find((r) => r[0] === 'TC-AUTH-003')!;
    expect(row).toEqual([
      auth3.caseId, auth3.module, auth3.feature, auth3.scenario, auth3.preconditions, auth3.steps, auth3.testData,
      auth3.expectedResult, auth3.priority, auth3.type, auth3.status,
    ]);

    // Importing into a fresh project preserves every valid case with no errors or unknown columns.
    const target = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'Target' }));
    const preview = prepareImport(target.data, target.id, rowsFromTable(table));
    expect(preview.unknownColumns).toEqual([]);
    expect(preview.missingColumns).toEqual([]);
    expect(preview.valid).toHaveLength(d.testCases.length);
  });

  it('quotes commas, double quotes and line breaks per RFC 4180', () => {
    const tc = sampleData().testCases[0];
    const special = {
      ...tc,
      scenario: 'Handle "quoted", comma-separated values',
      steps: '1. Open page\n2. Enter "a, b"',
    };
    const csv = testCasesToCsv([special]);
    expect(csv).toContain('"Handle ""quoted"", comma-separated values"');
    expect(csv).toContain('"1. Open page\n2. Enter ""a, b"""');
    const parsed = parseDelimited(csv);
    expect(parsed[1][3]).toBe(special.scenario);
    expect(parsed[1][5]).toBe(special.steps);
  });

  it('exports an empty project with headings only', () => {
    const p = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'Empty' }));
    const csv = buildTestCasesCsv(p.data, p.id);
    expect(parseDelimited(csv)).toEqual([[...TEST_CASE_CSV_HEADERS]]);
  });
});

describe('Excel export – execution results', () => {
  it('contains summary, results, history and defects sheets with correct data', async () => {
    const d = sampleData();
    const wb = await roundTrip(buildExecutionWorkbook(d, SAMPLE_PROJECT_ID, NOW));
    expect(wb.worksheets.map((w) => w.name)).toEqual(['Summary', 'Execution Results', 'Execution History', 'Defects']);

    const results = rowsOf(wb.getWorksheet('Execution Results')!);
    expect(results[0]).toEqual([...RESULT_HEADERS]);
    expect(results).toHaveLength(24 + 1); // deprecated case excluded
    const statusCol = RESULT_HEADERS.indexOf('Execution Status');
    const counts = results.slice(1).reduce<Record<string, number>>((acc, r) => ({ ...acc, [r[statusCol]]: (acc[r[statusCol]] ?? 0) + 1 }), {});
    expect(counts).toEqual({ Passed: 15, Failed: 5, Blocked: 2, 'Not Executed': 2 });
    // Latest run wins: TC-CART-002 failed on 12-03, passed on retest 12-10.
    const cart2 = results.find((r) => r[0] === 'TC-CART-002')!;
    expect(cart2[statusCol]).toBe('Passed');
    expect(cart2[RESULT_HEADERS.indexOf('Executed On')]).toBe('2026-12-10');
    expect(cart2[RESULT_HEADERS.indexOf('Runs')]).toBe('2');
    expect(cart2[RESULT_HEADERS.indexOf('Linked Defects')]).toBe('BUG-003');
    // Unexecuted rows carry no result data.
    const notRun = results.find((r) => r[statusCol] === 'Not Executed')!;
    expect(notRun[RESULT_HEADERS.indexOf('Actual Result')]).toBe('');

    const history = rowsOf(wb.getWorksheet('Execution History')!);
    expect(history[0]).toEqual([...HISTORY_HEADERS]);
    expect(history).toHaveLength(d.executions.length + 1);
    const dates = history.slice(1).map((r) => r[0]);
    expect(dates).toEqual([...dates].sort().reverse());

    const defects = rowsOf(wb.getWorksheet('Defects')!);
    expect(defects[0]).toEqual([...DEFECT_HEADERS]);
    expect(defects.slice(1).map((r) => r[0])).toEqual(['BUG-001', 'BUG-002', 'BUG-003', 'BUG-004', 'BUG-005', 'BUG-006', 'BUG-007']);
    expect(defects.find((r) => r[0] === 'BUG-001')![DEFECT_HEADERS.indexOf('Linked Test Case')]).toBe('TC-AUTH-003');

    const summary = rowsOf(wb.getWorksheet('Summary')!);
    const value = (label: string) => summary.find((r) => r[0] === label)?.[1];
    expect(value('Total test cases (in scope)')).toBe('24');
    expect(value('Passed')).toBe('15');
    expect(value('Not Executed')).toBe('2');
    expect(value('Pass rate – passed / executed (%)')).toBe('68.2');
    expect(value('Critical defects')).toBe('2');
  });

  it('sanitises file names', () => {
    expect(safeFileName('ShopEase Web Store – Release 2.4')).toBe('ShopEase_Web_Store_Release_2.4');
    expect(safeFileName('///')).toBe('project');
  });
});

describe('HTML report', () => {
  const d = sampleData();
  const html = generateHtmlReport(d, SAMPLE_PROJECT_ID, NOW);

  it('is a complete document with the summary figures', () => {
    expect(html.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(html).toContain('ShopEase Web Store');
    expect(html).toContain('<div class="v">68.2%</div><div class="l">Pass rate</div>');
    expect(html).toContain('<div class="v">2</div><div class="l">Not executed</div>');
  });

  it('separates passed, failed, blocked and not-executed cases', () => {
    for (const [label, n] of [['Passed', 15], ['Failed', 5], ['Blocked', 2], ['Not Executed', 2]] as const) {
      expect(html).toContain(`>${label}</span> ${n} test cases</h3>`);
    }
  });

  it('escapes user-entered content', () => {
    const tc = d.testCases.find((t) => t.caseId === 'TC-AUTH-001')!;
    tc.scenario = '<img src=x onerror=alert(1)>';
    d.executions.find((e) => e.testCaseId === tc.id)!.actualResult = '<script>alert(1)</script>';
    const out = generateHtmlReport(d, SAMPLE_PROJECT_ID, NOW);
    expect(out).not.toContain('<img src=x');
    expect(out).not.toContain('<script>alert');
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(escapeHtml(`"'&`)).toBe('&quot;&#39;&amp;');
  });

  it('handles an empty project gracefully', () => {
    const p = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'Empty' }));
    const out = generateHtmlReport(p.data, p.id, NOW);
    expect(out).toContain('No test cases in this project yet.');
    expect(out).toContain('No defects have been raised.');
    expect(out).toContain('No executions have been recorded.');
  });
});

describe('text summary', () => {
  it('lists failing cases with their defects', () => {
    const s = textSummary(buildReport(sampleData(), SAMPLE_PROJECT_ID, NOW));
    expect(s).toContain('Pass rate (passed / executed): 68.2%');
    expect(s).toContain('TC-AUTH-003 [Failed]');
    expect(s).toContain('BUG-001');
    expect(s).toContain('TC-PAY-003 [Blocked]');
  });
});

import { IMPORT_COLUMNS, rowsToCsv } from '../domain/importCases';
import { buildReport } from '../domain/report';
import type { AppData, TestCase } from '../domain/types';

export const CSV_MIME = 'text/csv;charset=utf-8';

export const TEST_CASE_CSV_HEADERS = IMPORT_COLUMNS.map((c) => c.header);

/** Formats test cases as RFC 4180 CSV with the same columns accepted by the importer. */
export function testCasesToCsv(cases: readonly TestCase[]): string {
  const rows = cases.map((c) => IMPORT_COLUMNS.map((col) => c[col.field]));
  return rowsToCsv(TEST_CASE_CSV_HEADERS, rows);
}

/** CSV export containing all test case definitions for a project, ordered by Test Case ID. */
export function buildTestCasesCsv(data: AppData, projectId: string): string {
  return testCasesToCsv(buildReport(data, projectId).allCases);
}

export function safeFileName(name: string): string {
  return name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '') || 'project';
}

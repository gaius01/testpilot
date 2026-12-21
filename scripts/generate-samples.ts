// Writes the sample deliverables to ./samples:
//   - test cases and execution results workbooks (.xlsx)
//   - HTML execution report and plain-text summary
//   - a JSON backup that can be imported into the app
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SAMPLE_PROJECT_ID, sampleData } from '../src/data/sample';
import { buildReport, textSummary } from '../src/domain/report';
import { buildExecutionWorkbook, buildTestCasesWorkbook, workbookToBytes } from '../src/services/excelExport';
import { generateHtmlReport } from '../src/services/htmlReport';

const out = join(process.cwd(), 'samples');
mkdirSync(out, { recursive: true });
// Fixed timestamp so regenerated samples are reproducible.
const now = new Date('2026-12-15T17:00:00Z');
const data = sampleData();

const files: [string, string | Uint8Array][] = [
  ['ShopEase_test-cases.xlsx', await workbookToBytes(buildTestCasesWorkbook(data, SAMPLE_PROJECT_ID, now))],
  ['ShopEase_execution-results.xlsx', await workbookToBytes(buildExecutionWorkbook(data, SAMPLE_PROJECT_ID, now))],
  ['ShopEase_execution-report.html', generateHtmlReport(data, SAMPLE_PROJECT_ID, now)],
  ['ShopEase_execution-summary.txt', textSummary(buildReport(data, SAMPLE_PROJECT_ID, now)) + '\n'],
  ['testpilot-sample-backup.json', JSON.stringify(data, null, 2) + '\n'],
];
for (const [name, content] of files) {
  writeFileSync(join(out, name), content);
  console.log(`wrote samples/${name}`);
}

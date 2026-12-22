// Turns rows from an uploaded/pasted file (CSV, TSV, JSON or Excel) into validated
// test case inputs. Pure functions: the UI previews the result and only then
// applies importTestCases, so nothing is saved until the user confirms.
import { suggestCaseId } from './ids';
import {
  CASE_STATUSES,
  PRIORITIES,
  TEST_TYPES,
  type AppData,
  type CaseStatus,
  type Priority,
  type TestCase,
  type TestType,
} from './types';
import { isValid, validateTestCase, type ValidationErrors } from './validation';

/** One record from the source file, keyed by its original column heading. */
export type RawRow = Record<string, unknown>;

export type ImportField =
  | 'caseId' | 'module' | 'feature' | 'scenario' | 'preconditions' | 'steps'
  | 'testData' | 'expectedResult' | 'priority' | 'type' | 'status';

/** The template columns, in order. Same headings as the Excel test case export. */
export const IMPORT_COLUMNS: { field: ImportField; header: string; required: boolean; help: string }[] = [
  { field: 'caseId', header: 'Test Case ID', required: false, help: 'Unique in the project, e.g. TC-LOGIN-001. Left blank, one is generated.' },
  { field: 'module', header: 'Module', required: true, help: 'Area of the product, e.g. Authentication' },
  { field: 'feature', header: 'Feature', required: true, help: 'Specific feature, e.g. Login' },
  { field: 'scenario', header: 'Test Scenario', required: true, help: 'One line: what is being tested' },
  { field: 'preconditions', header: 'Preconditions', required: false, help: 'What must be true before starting' },
  { field: 'steps', header: 'Test Steps', required: true, help: 'Numbered steps, one per line' },
  { field: 'testData', header: 'Test Data', required: false, help: 'Exact inputs to use' },
  { field: 'expectedResult', header: 'Expected Result', required: true, help: 'The outcome that means the test passed' },
  { field: 'priority', header: 'Priority', required: false, help: `${PRIORITIES.join(', ')} (default Medium)` },
  { field: 'type', header: 'Test Type', required: false, help: `${TEST_TYPES.join(', ')} (default Functional)` },
  { field: 'status', header: 'Status', required: false, help: `${CASE_STATUSES.join(', ')} (default Ready)` },
];

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Accepted column headings (normalised) for each field: AI tools rarely use the exact names. */
const ALIASES: Record<ImportField, string[]> = {
  caseId: ['testcaseid', 'caseid', 'id', 'tcid', 'testid', 'tcno', 'testcaseno', 'testcasenumber'],
  module: ['module', 'area', 'component', 'modulename'],
  feature: ['feature', 'submodule', 'functionality', 'featurename'],
  scenario: ['testscenario', 'scenario', 'title', 'testcase', 'testcasetitle', 'testcasename', 'summary', 'name', 'testcasedescription'],
  preconditions: ['preconditions', 'precondition', 'prerequisites', 'prerequisite', 'preconditon'],
  steps: ['teststeps', 'steps', 'procedure', 'stepstoexecute', 'testprocedure'],
  testData: ['testdata', 'data', 'inputdata', 'inputs', 'input'],
  expectedResult: ['expectedresult', 'expectedresults', 'expected', 'expectedoutcome', 'expectedbehaviour', 'expectedbehavior'],
  priority: ['priority'],
  type: ['testtype', 'type', 'category', 'testcategory'],
  status: ['status', 'casestatus', 'testcasestatus'],
};

/** Maps each field to the source heading that supplies it. Unrecognised headings are reported. */
export function matchColumns(headers: string[]): { map: Partial<Record<ImportField, string>>; unknown: string[] } {
  const map: Partial<Record<ImportField, string>> = {};
  const unknown: string[] = [];
  for (const h of headers) {
    const k = key(h);
    const field = (Object.keys(ALIASES) as ImportField[]).find((f) => !map[f] && ALIASES[f].includes(k));
    if (field) map[field] = h;
    else if (k) unknown.push(h);
  }
  return { map, unknown };
}

// ------------------------------------------------------------------ parsing

/** RFC 4180 CSV parsing: quoted fields, escaped quotes, commas and line breaks inside quotes. */
export function parseDelimited(text: string, delimiter?: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.split(/\r?\n/).find((l) => l.trim()) ?? '';
  const delim = delimiter ?? detectDelimiter(firstLine);
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/** Spreadsheets paste as tab-separated; some locales export CSV with semicolons. */
function detectDelimiter(line: string): string {
  const [best] = [',', '\t', ';']
    .map((d) => ({ d, n: line.split(d).length - 1 }))
    .sort((a, b) => b.n - a.n);
  return best.n > 0 ? best.d : ',';
}

/** First non-empty row is the header row; fully blank rows are skipped. */
export function rowsFromTable(table: string[][]): RawRow[] {
  const nonEmpty = (r: string[]) => r.some((c) => String(c ?? '').trim() !== '');
  const start = table.findIndex(nonEmpty);
  if (start < 0) return [];
  const headers = table[start].map((h) => String(h ?? '').trim());
  return table.slice(start + 1).filter(nonEmpty).map((r) => {
    const obj: RawRow = {};
    headers.forEach((h, i) => { if (h) obj[h] = r[i] ?? ''; });
    return obj;
  });
}

/** Accepts an array of objects, or an object holding one ({ "testCases": [...] }). */
export function rowsFromJson(text: string): RawRow[] {
  const parsed: unknown = JSON.parse(text);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? Object.values(parsed as object).find(Array.isArray)
      : undefined;
  if (!list) throw new Error('The JSON must be a list of test cases, e.g. [ { "Test Case ID": "TC-001", … } ]');
  return list.filter((x): x is RawRow => !!x && typeof x === 'object' && !Array.isArray(x));
}

/**
 * Parses text pasted from an AI chat or a spreadsheet. Code fences and any prose
 * around a JSON list are ignored; anything else is read as CSV/TSV.
 */
export function rowsFromText(text: string): RawRow[] {
  const fenced = /```[a-zA-Z]*\s*\n([\s\S]*?)```/.exec(text);
  const body = (fenced ? fenced[1] : text).trim();
  if (!body) return [];
  const jsonStart = body.search(/[[{]/);
  if (jsonStart >= 0) {
    const end = Math.max(body.lastIndexOf(']'), body.lastIndexOf('}'));
    try {
      const rows = rowsFromJson(body.slice(jsonStart, end + 1));
      if (rows.length) return rows;
    } catch (err) {
      if (jsonStart === 0) throw new Error(`Could not read the JSON: ${(err as Error).message}`);
    }
  }
  return rowsFromTable(parseDelimited(body));
}

// ------------------------------------------------------------ normalising

const text = (v: unknown): string => {
  if (v === null || v === undefined) return '';
  if (Array.isArray(v)) {
    const items = v.map(text).filter(Boolean);
    // A list of steps: number them unless they already are.
    return items.every((s) => /^\d+[.)]/.test(s)) ? items.join('\n') : items.map((s, i) => `${i + 1}. ${s}`).join('\n');
  }
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v).replace(/\r\n?/g, '\n').replace(/\\n/g, '\n').trim();
};

const PRIORITY_ALIASES: Record<string, Priority> = { p0: 'Critical', p1: 'Critical', p2: 'High', p3: 'Medium', p4: 'Low', blocker: 'Critical', highest: 'Critical', urgent: 'Critical', med: 'Medium', normal: 'Medium', lowest: 'Low' };
const TYPE_ALIASES: Record<string, TestType> = { positive: 'Functional', happypath: 'Functional', boundary: 'Negative', validation: 'Negative', edgecase: 'Negative', security: 'Negative', userinterface: 'UI', usability: 'UI', endtoend: 'Integration', e2e: 'Integration', sanity: 'Smoke', regressiontest: 'Regression', backend: 'API' };
const STATUS_ALIASES: Record<string, CaseStatus> = { new: 'Draft', active: 'Ready', approved: 'Ready', open: 'Ready', obsolete: 'Deprecated', retired: 'Deprecated', inactive: 'Deprecated' };

function pick<T extends string>(raw: string, list: readonly T[], aliases: Record<string, T>, fallback: T, label: string, warnings: string[]): T {
  if (!raw) return fallback;
  const k = key(raw).replace(/(testing|tests|test)$/, '');
  const hit = list.find((v) => key(v) === k || key(v) === key(raw)) ?? aliases[k] ?? aliases[key(raw)];
  if (hit) return hit;
  warnings.push(`${label} "${raw}" is not recognised, so it was set to ${fallback}`);
  return fallback;
}

export interface ImportRow {
  /** Position in the source rows (used to remove a row from the import). */
  index: number;
  /** Row number as the user sees it: spreadsheet line, or position in a JSON list. */
  line: number;
  input: Partial<TestCase>;
  errors: ValidationErrors;
  warnings: string[];
  /** The ID was generated because the file left it blank. */
  generatedId: boolean;
}

export interface ImportPreview {
  rows: ImportRow[];
  valid: ImportRow[];
  unknownColumns: string[];
  missingColumns: string[];
}

/**
 * Maps, normalises and validates every row against the project's existing cases
 * and the rows before it, so duplicate IDs inside the file are caught too.
 * firstLine is the row number of the first record (2 for a file with a header row);
 * rows whose index is in skip are left out (the user removed them in the preview).
 */
export function prepareImport(
  data: AppData,
  projectId: string,
  raw: RawRow[],
  firstLine = 2,
  skip: ReadonlySet<number> = new Set(),
): ImportPreview {
  const headers = [...new Set(raw.flatMap((r) => Object.keys(r)))];
  const { map, unknown } = matchColumns(headers);
  const missingColumns = IMPORT_COLUMNS.filter((c) => c.required && !map[c.field]).map((c) => c.header);
  const taken: TestCase[] = data.testCases.filter((t) => t.projectId === projectId);
  const rows: ImportRow[] = [];
  raw.forEach((r, i) => {
    if (skip.has(i)) return;
    const get = (f: ImportField) => (map[f] ? text(r[map[f]!]) : '');
    const warnings: string[] = [];
    const input: Partial<TestCase> = {
      id: `import-${i}`,
      projectId,
      caseId: get('caseId'),
      module: get('module'),
      feature: get('feature'),
      scenario: get('scenario'),
      preconditions: get('preconditions'),
      steps: get('steps'),
      testData: get('testData'),
      expectedResult: get('expectedResult'),
      priority: pick(get('priority'), PRIORITIES, PRIORITY_ALIASES, 'Medium', 'Priority', warnings),
      type: pick(get('type'), TEST_TYPES, TYPE_ALIASES, 'Functional', 'Test type', warnings),
      status: pick(get('status'), CASE_STATUSES, STATUS_ALIASES, 'Ready', 'Status', warnings),
    };
    const generatedId = !input.caseId && !!input.module;
    if (generatedId) input.caseId = suggestCaseId(input.module!, taken.map((t) => t.caseId));
    // Feature is required by the app but often omitted by generators: fall back to the module.
    if (!input.feature && input.module) {
      input.feature = input.module;
      warnings.push('No feature given, so the module name was used');
    }
    const errors = validateTestCase(input, taken);
    if (isValid(errors)) taken.push(input as TestCase);
    rows.push({ index: i, line: firstLine + i, input, errors, warnings, generatedId });
  });
  return { rows, valid: rows.filter((r) => isValid(r.errors)), unknownColumns: unknown, missingColumns };
}

/** Plain-English summary of a row's validation errors for the preview table. */
export const describeErrors = (errors: ValidationErrors) => Object.values(errors).join('; ');

// --------------------------------------------------------------- template

const EXAMPLES: Record<ImportField, string>[] = [
  {
    caseId: 'TC-LOGIN-001', module: 'Authentication', feature: 'Login', scenario: 'Log in with valid credentials',
    preconditions: 'User account exists and is active', steps: '1. Open the login page\n2. Enter a valid email and password\n3. Click "Log in"',
    testData: 'jane@example.com / Passw0rd!', expectedResult: 'User lands on the dashboard and their name is shown in the header',
    priority: 'Critical', type: 'Smoke', status: 'Ready',
  },
  {
    caseId: 'TC-LOGIN-002', module: 'Authentication', feature: 'Login', scenario: 'Log in with a wrong password',
    preconditions: 'User account exists', steps: '1. Open the login page\n2. Enter a valid email and a wrong password\n3. Click "Log in"',
    testData: 'jane@example.com / wrong123', expectedResult: '"Invalid email or password" is shown and the user stays on the login page',
    priority: 'High', type: 'Negative', status: 'Ready',
  },
];

export const csvCell = (v: string) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** Serialises rows as RFC 4180 CSV with a UTF-8 BOM so Excel and Google Sheets preserve Unicode. */
export function rowsToCsv(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [headers, ...rows];
  return '\uFEFF' + lines.map((l) => l.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

/** CSV template with the expected headings and two worked examples. Opens in Excel or Google Sheets. */
export function templateCsv(): string {
  return rowsToCsv(
    IMPORT_COLUMNS.map((c) => c.header),
    EXAMPLES.map((ex) => IMPORT_COLUMNS.map((c) => ex[c.field])),
  );
}

/** Prompt to paste into ChatGPT, Claude, Gemini etc. Its output can be pasted or uploaded as is. */
export function aiPrompt(feature = '<paste the requirements, user story, PRD or a description of the feature here>'): string {
  const keys = IMPORT_COLUMNS.map((c) => `- "${c.header}": ${c.help.replace(/\.? ?Left blank, one is generated\./, '').replace(/ \(default \w+\)/, '')}`).join('\n');
  return `You are a senior QA engineer. Write manual test cases for the feature described at the end.

Return ONLY a JSON array, with no other text. Each item must have exactly these keys:
${keys}

Rules:
- "Test Case ID" must be unique and use the format TC-<MODULE>-<NNN>, e.g. TC-LOGIN-001 (letters, numbers and hyphens only).
- "Test Steps" are numbered and separated by \\n, e.g. "1. Open the login page\\n2. Enter the email".
- "Expected Result" must be specific and observable, never "works as expected".
- Use "Ready" for "Status".
- Cover the happy path, negative cases, boundary values, validation and error messages, permissions, and anything the requirements say must NOT happen.
- Write 15 to 30 test cases, ordered by module.

Feature to test:
${feature}`;
}

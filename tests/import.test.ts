import { describe, expect, it } from 'vitest';
import {
  aiPrompt,
  matchColumns,
  parseDelimited,
  prepareImport,
  rowsFromJson,
  rowsFromTable,
  rowsFromText,
  templateCsv,
} from '../src/domain/importCases';
import { emptyData } from '../src/domain/types';
import { importTestCases, saveProject } from '../src/store/operations';
import { buildTestCasesWorkbook, workbookToBytes } from '../src/services/excelExport';
import { rowsFromXlsx } from '../src/services/importFile';
import { sampleData, SAMPLE_PROJECT_ID } from '../src/data/sample';
import { ok, projectWithCase } from './fixtures';

describe('parsing files and pasted text', () => {
  it('reads quoted CSV fields with commas, quotes and line breaks', () => {
    const t = parseDelimited('a,b,c\r\n"x, y","say ""hi""","1. one\n2. two"\r\n');
    expect(t).toEqual([['a', 'b', 'c'], ['x, y', 'say "hi"', '1. one\n2. two']]);
  });

  it('detects tab-separated rows pasted from a spreadsheet and skips blank rows', () => {
    const rows = rowsFromTable(parseDelimited('\nModule\tFeature\nLogin\tSign in\n\t\n'));
    expect(rows).toEqual([{ Module: 'Login', Feature: 'Sign in' }]);
  });

  it('reads an AI reply with prose and a fenced JSON block', () => {
    const reply = 'Sure, here are the test cases:\n```json\n[{"Module":"Login","Test Steps":["Open page","Submit"]}]\n```\nLet me know!';
    expect(rowsFromText(reply)).toEqual([{ Module: 'Login', 'Test Steps': ['Open page', 'Submit'] }]);
  });

  it('accepts a JSON object wrapping the list, and reports invalid JSON clearly', () => {
    expect(rowsFromJson('{"testCases":[{"Module":"A"}]}')).toEqual([{ Module: 'A' }]);
    expect(() => rowsFromText('[{"Module": }]')).toThrow(/Could not read the JSON/);
    expect(() => rowsFromJson('{"a":1}')).toThrow(/list of test cases/);
  });

  it('falls back to CSV when the text is not JSON', () => {
    expect(rowsFromText('Module,Feature\nCart,"Add [x] item"')).toEqual([{ Module: 'Cart', Feature: 'Add [x] item' }]);
  });

  it('matches column headings loosely and lists unknown ones', () => {
    const { map, unknown } = matchColumns(['ID', 'Title', 'Steps', 'Expected', 'Owner']);
    expect(map).toMatchObject({ caseId: 'ID', scenario: 'Title', steps: 'Steps', expectedResult: 'Expected' });
    expect(unknown).toEqual(['Owner']);
  });
});

describe('preparing an import', () => {
  it('turns the CSV template into valid test cases', () => {
    const rows = rowsFromTable(parseDelimited(templateCsv()));
    const p = prepareImport(emptyData(), 'new', rows);
    expect(p.missingColumns).toEqual([]);
    expect(p.valid).toHaveLength(2);
    expect(p.valid[0].input).toMatchObject({ caseId: 'TC-LOGIN-001', priority: 'Critical', type: 'Smoke', status: 'Ready' });
    expect(p.valid[0].input.steps).toContain('\n2. Enter');
  });

  it('normalises values, fills defaults and numbers step lists', () => {
    const p = prepareImport(emptyData(), 'p', [
      { Module: 'Login', Feature: 'Sign in', Scenario: 'S', Steps: ['Open', 'Submit'], Expected: 'OK', Priority: 'p2', Type: 'Negative Testing', Status: 'active' },
      { Module: 'Login', Scenario: 'T', Steps: '1. a', Expected: 'OK', Priority: 'whenever', Type: '' },
    ]);
    expect(p.rows[0].input).toMatchObject({ priority: 'High', type: 'Negative', status: 'Ready', steps: '1. Open\n2. Submit' });
    expect(p.rows[1].input).toMatchObject({ priority: 'Medium', type: 'Functional', feature: 'Login' });
    expect(p.rows[1].warnings.join(' ')).toMatch(/Priority "whenever" is not recognised/);
    expect(p.rows[1].warnings.join(' ')).toMatch(/No feature given/);
  });

  it('generates missing IDs without clashing with the project or the file', () => {
    const { data, projectId } = projectWithCase({ caseId: 'TC-LOGIN-001' });
    const base = { Module: 'Login', Feature: 'F', Scenario: 'S', Steps: '1. x', Expected: 'y' };
    const p = prepareImport(data, projectId, [base, { ...base, ID: 'TC-LOGIN-002' }, base]);
    expect(p.rows.map((r) => r.input.caseId)).toEqual(['TC-LOGIN-002', 'TC-LOGIN-002', 'TC-LOGIN-003']);
    expect(p.rows[0].generatedId).toBe(true);
    // The explicit ID in row 2 now clashes with the ID generated for row 1.
    expect(p.rows[1].errors.caseId).toMatch(/already exists/);
    expect(p.valid).toHaveLength(2);
  });

  it('flags rows that are missing required fields or duplicate an existing ID', () => {
    const { data, projectId } = projectWithCase({ caseId: 'TC-001' });
    const p = prepareImport(data, projectId, [
      { ID: 'tc-001', Module: 'Login', Feature: 'F', Scenario: 'S', Steps: 's', Expected: 'e' },
      { ID: 'TC-002', Module: 'Login', Feature: 'F', Scenario: '', Steps: 's', Expected: '   ' },
    ], 2);
    expect(p.rows[0]).toMatchObject({ line: 2, errors: { caseId: expect.stringMatching(/already exists/) } });
    expect(p.rows[1].errors).toMatchObject({ scenario: 'Test Scenario is required', expectedResult: 'Expected Result is required' });
    expect(p.valid).toHaveLength(0);
  });

  it('reports required columns that are missing and leaves out removed rows', () => {
    const p = prepareImport(emptyData(), 'p', [{ Module: 'A', Notes: 'n' }, { Module: 'B' }], 2, new Set([0]));
    expect(p.missingColumns).toEqual(['Feature', 'Test Scenario', 'Test Steps', 'Expected Result']);
    expect(p.rows.map((r) => r.line)).toEqual([3]);
  });

  it('includes the allowed values in the AI prompt', () => {
    const prompt = aiPrompt('Shopping cart');
    expect(prompt).toContain('"Test Case ID"');
    expect(prompt).toContain('Critical, High, Medium, Low');
    expect(prompt).toContain('Functional, Regression, Smoke, Integration, Negative, API, UI');
    expect(prompt.endsWith('Shopping cart')).toBe(true);
  });
});

describe('importing', () => {
  it('creates every case in one change and adds their modules to the project', () => {
    const p = ok(saveProject(emptyData(), { qaEngineer: 'QA', name: 'Imported' }));
    const rows = rowsFromTable(parseDelimited(templateCsv()));
    const prep = prepareImport(p.data, p.id, rows);
    const r = ok(importTestCases(p.data, p.id, prep.valid.map((x) => x.input)));
    expect(r.data.testCases).toHaveLength(2);
    expect(r.data.testCases.every((t) => t.projectId === p.id && !t.id.startsWith('import-'))).toBe(true);
    expect(r.data.projects[0].modules).toEqual(['Authentication']);
  });

  it('saves nothing if any case is invalid', () => {
    const { data, projectId } = projectWithCase({ caseId: 'TC-001' });
    const r = importTestCases(data, projectId, [
      { caseId: 'TC-002', module: 'M', feature: 'F', scenario: 'S', steps: 's', expectedResult: 'e', priority: 'Low', type: 'UI', status: 'Ready' },
      { caseId: 'TC-001', module: 'M', feature: 'F', scenario: 'S', steps: 's', expectedResult: 'e', priority: 'Low', type: 'UI', status: 'Ready' },
    ]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.file).toMatch(/^TC-001: .*already exists/);
    expect(importTestCases(data, projectId, []).ok).toBe(false);
  });

  it('round-trips the Excel test case export', async () => {
    const data = sampleData();
    const bytes = await workbookToBytes(buildTestCasesWorkbook(data, SAMPLE_PROJECT_ID));
    const rows = await rowsFromXlsx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    const original = data.testCases.filter((t) => t.projectId === SAMPLE_PROJECT_ID);
    expect(rows).toHaveLength(original.length);

    const p = ok(saveProject(data, { qaEngineer: 'QA', name: 'Copy of ShopEase' }));
    const prep = prepareImport(p.data, p.id, rows);
    expect(prep.rows.filter((r) => Object.keys(r.errors).length)).toEqual([]);
    expect(prep.rows.flatMap((r) => r.warnings)).toEqual([]);
    const r = ok(importTestCases(p.data, p.id, prep.valid.map((x) => x.input)));
    const copied = r.data.testCases.filter((t) => t.projectId === p.id);
    const pick = ({ caseId, module, feature, scenario, preconditions, steps, testData, expectedResult, priority, type, status }: typeof original[number]) =>
      ({ caseId, module, feature, scenario, preconditions, steps, testData, expectedResult, priority, type, status });
    expect(copied.map(pick).sort((a, b) => a.caseId.localeCompare(b.caseId))).toEqual(original.map(pick).sort((a, b) => a.caseId.localeCompare(b.caseId)));
  });
});

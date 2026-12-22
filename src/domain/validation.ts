import {
  CASE_STATUSES,
  DEFECT_STATUSES,
  EXECUTION_STATUSES,
  PRIORITIES,
  SEVERITIES,
  TEST_TYPES,
  type Attachment,
  type Defect,
  type Execution,
  type Prd,
  type Project,
  type TestCase,
} from './types';

/** Field name -> human-readable error message. Empty object means valid. */
export type ValidationErrors = Record<string, string>;

export const isValid = (errors: ValidationErrors) => Object.keys(errors).length === 0;

/** Evidence kept in browser storage (demo mode). */
export const MAX_EVIDENCE_BYTES = 750 * 1024;
/** Evidence uploaded to Supabase Storage (signed-in mode). */
export const MAX_CLOUD_EVIDENCE_BYTES = 10 * 1024 * 1024;

export const evidenceLimit = (cloud: boolean) => (cloud ? MAX_CLOUD_EVIDENCE_BYTES : MAX_EVIDENCE_BYTES);
export const formatBytes = (n: number) => (n >= 1024 * 1024 ? `${Math.round((n / 1024 / 1024) * 10) / 10} MB` : `${Math.round(n / 1024)} KB`);
export const CASE_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{1,39}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const blank = (v: unknown) => typeof v !== 'string' || v.trim() === '';

export function oneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}

function requireFields<T>(
  input: Partial<T>,
  fields: [keyof T & string, string][],
  errors: ValidationErrors,
) {
  for (const [field, label] of fields) {
    if (blank(input[field])) errors[field] = `${label} is required`;
  }
}

/** Case-insensitive, whitespace-tolerant ID normalisation for duplicate checks. */
export const normaliseId = (id: string) => id.trim().toUpperCase();

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function validateProject(
  input: Partial<Project>,
  existing: Project[] = [],
): ValidationErrors {
  const errors: ValidationErrors = {};
  requireFields(input, [['name', 'Project name'], ['qaEngineer', 'QA engineer']], errors);
  if (!errors.name) {
    const name = input.name!.trim().toLowerCase();
    if (existing.some((p) => p.id !== input.id && p.name.trim().toLowerCase() === name)) {
      errors.name = 'A project with this name already exists';
    }
  }
  return errors;
}

export function validateTestCase(
  input: Partial<TestCase>,
  allCases: TestCase[],
): ValidationErrors {
  const errors: ValidationErrors = {};
  requireFields(
    input,
    [
      ['caseId', 'Test Case ID'],
      ['module', 'Module'],
      ['feature', 'Feature'],
      ['scenario', 'Test Scenario'],
      ['steps', 'Test Steps'],
      ['expectedResult', 'Expected Result'],
    ],
    errors,
  );

  if (!errors.caseId) {
    const caseId = input.caseId!.trim();
    if (!CASE_ID_PATTERN.test(caseId)) {
      errors.caseId =
        'Test Case ID must be 2–40 characters: letters, numbers, hyphens or underscores';
    } else if (
      allCases.some(
        (tc) =>
          tc.id !== input.id &&
          tc.projectId === input.projectId &&
          normaliseId(tc.caseId) === normaliseId(caseId),
      )
    ) {
      errors.caseId = `Test Case ID "${caseId}" already exists in this project`;
    }
  }
  if (!oneOf(PRIORITIES, input.priority)) errors.priority = 'Select a valid priority';
  if (!oneOf(TEST_TYPES, input.type)) errors.type = 'Select a valid test type';
  if (!oneOf(CASE_STATUSES, input.status)) errors.status = 'Select a valid status';
  return errors;
}

export function validateEvidence(file: Attachment | undefined): string | undefined {
  if (!file) return undefined;
  const cloud = Boolean(file.path);
  if (file.size > evidenceLimit(cloud)) {
    return `Evidence must be ${formatBytes(evidenceLimit(cloud))} or smaller${cloud ? '' : ' (it is stored in the browser)'}`;
  }
  return undefined;
}

export function validateExecution(input: Partial<Execution>, today?: string): ValidationErrors {
  const errors: ValidationErrors = {};
  if (blank(input.testCaseId)) errors.testCaseId = 'Execution must be linked to a test case';
  if (!oneOf(EXECUTION_STATUSES, input.status)) {
    errors.status = 'Execution status must be Passed, Failed or Blocked';
  }
  if (blank(input.executedOn)) {
    errors.executedOn = 'Execution date is required';
  } else if (!isValidIsoDate(input.executedOn!)) {
    errors.executedOn = 'Execution date must be a valid date (YYYY-MM-DD)';
  } else if (today && input.executedOn! > today) {
    errors.executedOn = 'Execution date cannot be in the future';
  }
  // Failed / Blocked results are only useful if we record what actually happened.
  if ((input.status === 'Failed' || input.status === 'Blocked') && blank(input.actualResult)) {
    errors.actualResult = `Actual Result is required when a test is ${input.status}`;
  }
  if (input.status === 'Blocked' && blank(input.notes)) {
    errors.notes = 'Explain what is blocking this test in the tester notes';
  }
  const evidenceError = validateEvidence(input.evidence);
  if (evidenceError) errors.evidence = evidenceError;
  return errors;
}

/** An optional web link (ticket, PRD…): must be http(s) so it can never run script when opened. */
export function validateLink(value: string | undefined): string | undefined {
  const v = value?.trim();
  if (!v) return undefined;
  try {
    const u = new URL(v);
    if (u.protocol === 'http:' || u.protocol === 'https:') return undefined;
  } catch {
    /* fall through */
  }
  return 'Enter a full web link starting with https://';
}

/** Only http(s) links are ever rendered as clickable. */
export const safeLink = (value: string | undefined) => (value?.trim() && !validateLink(value) ? value.trim() : undefined);

/** Longest PRD kept (characters): roughly 50 pages of text. */
export const MAX_PRD_CHARS = 200_000;

export function validatePrd(input: Partial<Prd>, existing: Prd[] = []): ValidationErrors {
  const errors: ValidationErrors = {};
  requireFields(input, [['title', 'Title'], ['content', 'Requirements text']], errors);
  if (!errors.title && input.title!.trim().length > 200) errors.title = 'Keep the title under 200 characters';
  if (!errors.title && existing.some((p) => p.id !== input.id && p.projectId === input.projectId && p.title.trim().toLowerCase() === input.title!.trim().toLowerCase())) {
    errors.title = 'This project already has a PRD with this title';
  }
  if (!errors.content && input.content!.length > MAX_PRD_CHARS) errors.content = `The PRD is too long (${input.content!.length.toLocaleString()} characters). Keep it under ${MAX_PRD_CHARS.toLocaleString()}, or split it into several PRDs.`;
  const link = validateLink(input.ticketUrl);
  if (link) errors.ticketUrl = link;
  return errors;
}

export function validateDefect(input: Partial<Defect>, allDefects: Defect[]): ValidationErrors {
  const errors: ValidationErrors = {};
  const linkError = validateLink(input.ticketUrl);
  if (linkError) errors.ticketUrl = linkError;
  requireFields(
    input,
    [
      ['bugId', 'Bug ID'],
      ['title', 'Defect title'],
      ['module', 'Module'],
      ['stepsToReproduce', 'Steps to reproduce'],
      ['expectedResult', 'Expected result'],
      ['actualResult', 'Actual result'],
      ['environment', 'Environment'],
    ],
    errors,
  );
  if (!errors.bugId) {
    const bugId = input.bugId!.trim();
    if (
      allDefects.some(
        (d) =>
          d.id !== input.id &&
          d.projectId === input.projectId &&
          normaliseId(d.bugId) === normaliseId(bugId),
      )
    ) {
      errors.bugId = `Bug ID "${bugId}" already exists in this project`;
    }
  }
  if (!oneOf(SEVERITIES, input.severity)) errors.severity = 'Select a valid severity';
  if (!oneOf(PRIORITIES, input.priority)) errors.priority = 'Select a valid priority';
  if (!oneOf(DEFECT_STATUSES, input.status)) errors.status = 'Select a valid defect status';
  const evidenceError = validateEvidence(input.evidence);
  if (evidenceError) errors.evidence = evidenceError;
  return errors;
}

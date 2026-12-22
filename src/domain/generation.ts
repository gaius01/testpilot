// AI test case generation: builds the one request sent to DeepSeek for a PRD.
// Only the chosen PRD is sent: no other PRDs, tickets or earlier test cases, so the
// cases follow this PRD's scope and nothing else.
import { CASE_STATUSES, PRIORITIES, TEST_TYPES, type AppData, type CaseStatus } from './types';
import type { RawRow } from './importCases';

/** Most test cases asked for in one generation (the reply has to fit DeepSeek's output limit). */
export const MAX_GENERATE = 30;
/** The part of a PRD sent with one generation, in characters (about 20,000 words). */
export const PRD_PROMPT_CHARS = 120_000;

export interface GenerateOptions {
  /** Roughly how many test cases to write. */
  count: number;
  /** Extra instructions, e.g. "only the refund flow" or "include API cases". */
  focus?: string;
  /** Status the generated cases get (Draft by default, so someone reviews them first). */
  status?: CaseStatus;
}

export interface GenerationPrompt {
  prompt: string;
  /** True when only the first PRD_PROMPT_CHARS characters of the PRD could be sent. */
  truncated: boolean;
}

/**
 * Test cases that are already complete in a reply that is still arriving (or was cut
 * off): every whole {...} object inside the first [...] list.
 */
export function completedObjects(text: string): RawRow[] {
  const start = text.indexOf('[');
  if (start < 0) return [];
  const rows: RawRow[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let objStart = -1;
  for (let i = start + 1; i < text.length; i++) {
    const c = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (c === '\\') escaped = true;
      else if (c === '"') inString = false;
      continue;
    }
    if (c === '"') inString = true;
    else if (c === '{') {
      if (depth === 0) objStart = i;
      depth++;
    } else if (c === '}') {
      depth--;
      if (depth === 0 && objStart >= 0) {
        try {
          const obj = JSON.parse(text.slice(objStart, i + 1));
          if (obj && typeof obj === 'object' && !Array.isArray(obj)) rows.push(obj as RawRow);
        } catch {
          /* not valid JSON: skip it */
        }
        objStart = -1;
      }
    } else if (c === ']' && depth === 0) break;
  }
  return rows;
}

export interface GenerationPrompt {
  prompt: string;
  /** True when only the first PRD_PROMPT_CHARS characters of the PRD could be sent. */
  truncated: boolean;
}

/** Statuses the generated cases can be saved with. */
export const GENERATED_STATUSES: readonly CaseStatus[] = CASE_STATUSES.filter((s) => s !== 'Deprecated');

export function buildGenerationPrompt(data: AppData, prdId: string, opts: GenerateOptions): GenerationPrompt {
  const prd = data.prds.find((p) => p.id === prdId);
  if (!prd) throw new Error('PRD not found');
  const project = data.projects.find((p) => p.id === prd.projectId);
  const count = Math.max(1, Math.min(MAX_GENERATE, Math.round(opts.count) || 20));
  const status = opts.status ?? 'Draft';
  const modules = project?.modules ?? [];
  const truncated = prd.content.length > PRD_PROMPT_CHARS;

  const parts = [
    'Write manual test cases for the PRD at the end of this message.',
    `## Output
Return a JSON object, with no other text: {"testCases": [ ... ]}. Each test case has exactly these keys:
- "Module": the module or area of the product${modules.length ? `; use one of these where it fits: ${modules.join(', ')}` : ''}
- "Feature": the feature within the module
- "Test Scenario": one line saying what is being tested
- "Preconditions": what must be true before starting ("" if nothing)
- "Test Steps": numbered steps separated by \\n, e.g. "1. Open the login page\\n2. Enter the email"
- "Test Data": the exact values to use ("" if none)
- "Expected Result": specific and observable, never "works as expected"
- "Priority": one of ${PRIORITIES.join(', ')}
- "Test Type": one of ${TEST_TYPES.join(', ')}
- "Status": "${status}"`,
    `## Rules
- Stay strictly within the scope of the PRD. Only test behaviour the PRD describes. Do not add features, screens, rules or edge cases it does not mention, and do not assume how anything outside it works.
- Cover every requirement and acceptance criterion in the PRD: the happy path, negative cases, boundary values, validation and error messages, permissions and roles, and anything the PRD says must NOT happen, wherever the PRD defines them.
- Write up to ${count} test cases. If the PRD is small, write fewer: never pad with cases outside its scope.
- Do not write two test cases that check the same thing.
- Use the product's own names for screens, buttons and messages, exactly as written in the PRD.
- Order the test cases by module, then by priority.`,
  ];
  if (opts.focus?.trim()) {
    parts.push(`## Instructions from the QA engineer
${opts.focus.trim()}
(These narrow or shape the work but never widen the scope beyond the PRD.)`);
  }
  parts.push(`## PRD: ${prd.title}${truncated ? `\n(Only the first ${PRD_PROMPT_CHARS.toLocaleString()} characters of the PRD are included.)` : ''}
<<<PRD
${truncated ? prd.content.slice(0, PRD_PROMPT_CHARS) : prd.content}
PRD>>>`);
  return { prompt: parts.join('\n\n'), truncated };
}

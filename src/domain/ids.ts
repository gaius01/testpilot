import { normaliseId } from './validation';

export const uid = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

/** Local calendar date as YYYY-MM-DD (avoids UTC off-by-one around midnight). */
export function todayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Turn a module name into an ID-friendly token: "User Login" -> "USERLOGIN". */
export function moduleToken(module: string): string {
  const token = module.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return token.slice(0, 10) || 'GEN';
}

/**
 * Next sequential ID for a prefix, e.g. nextSequentialId('TC-LOGIN-', ['TC-LOGIN-001','TC-LOGIN-007'])
 * returns 'TC-LOGIN-008'. Gaps are not reused, so deleted IDs are never recycled.
 */
export function nextSequentialId(prefix: string, existingIds: string[], pad = 3): string {
  const p = normaliseId(prefix);
  let max = 0;
  for (const id of existingIds) {
    const n = normaliseId(id);
    if (!n.startsWith(p)) continue;
    const rest = n.slice(p.length);
    if (/^\d+$/.test(rest)) max = Math.max(max, Number(rest));
  }
  return `${prefix}${String(max + 1).padStart(pad, '0')}`;
}

export const suggestCaseId = (module: string, existingIds: string[]) =>
  nextSequentialId(`TC-${moduleToken(module)}-`, existingIds);

export const suggestBugId = (existingIds: string[]) => nextSequentialId('BUG-', existingIds);

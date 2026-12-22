import { emptyData, type AppData } from '../domain/types';
import { normaliseData } from '../domain/environments';

export const STORAGE_KEY = 'testpilot:data:v1';

export interface LoadResult {
  data: AppData;
  /** True when nothing was stored yet (first launch). */
  fresh: boolean;
  /** Set when stored data existed but could not be read. */
  error?: string;
}

const isArr = (v: unknown): v is unknown[] => Array.isArray(v);

/** Defensive parse: tolerate missing collections, reject obviously broken data. */
export function parseData(raw: string): AppData {
  const parsed = JSON.parse(raw) as Partial<AppData>;
  if (!parsed || typeof parsed !== 'object') throw new Error('Stored data is not an object');
  const data = emptyData();
  if (isArr(parsed.projects)) data.projects = parsed.projects;
  if (isArr(parsed.testCases)) data.testCases = parsed.testCases;
  if (isArr(parsed.executions)) data.executions = parsed.executions;
  if (isArr(parsed.defects)) data.defects = parsed.defects;
  if (isArr(parsed.prds)) data.prds = parsed.prds;
  data.projects = data.projects.map((p) => ({ ...p, modules: isArr(p.modules) ? p.modules : [] }));
  // Data saved before environments existed starts in the first environment.
  return normaliseData(data);
}

export function loadData(storage: Storage = localStorage): LoadResult {
  let raw: string | null = null;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { data: emptyData(), fresh: false, error: 'Browser storage is not available' };
  }
  if (raw == null) return { data: emptyData(), fresh: true };
  try {
    return { data: parseData(raw), fresh: false };
  } catch {
    backupCorrupt(storage);
    return {
      data: emptyData(),
      fresh: false,
      error: 'Saved data was unreadable and has been ignored. A backup copy was kept.',
    };
  }
}

/** Returns an error message instead of throwing (e.g. storage quota exceeded). */
export function saveData(data: AppData, storage: Storage = localStorage): string | undefined {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(data));
    return undefined;
  } catch {
    return 'Could not save: browser storage is full. Remove large evidence attachments and try again.';
  }
}

export function backupCorrupt(storage: Storage = localStorage) {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw != null) storage.setItem(`${STORAGE_KEY}:corrupt-backup`, raw);
  } catch {
    /* ignore */
  }
}

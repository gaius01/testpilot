import { describe, expect, it } from 'vitest';
import { STORAGE_KEY, loadData, saveData } from '../src/store/persistence';
import { sampleData } from '../src/data/sample';

describe('persistence', () => {
  it('reports a fresh start when nothing is stored', () => {
    expect(loadData(localStorage)).toMatchObject({ fresh: true, data: { projects: [] } });
  });

  it('round-trips data through localStorage', () => {
    const d = sampleData();
    expect(saveData(d, localStorage)).toBeUndefined();
    expect(loadData(localStorage)).toEqual({ fresh: false, data: d });
  });

  it('recovers from corrupt data and keeps a backup', () => {
    localStorage.setItem(STORAGE_KEY, '{not json');
    const r = loadData(localStorage);
    expect(r.error).toMatch(/unreadable/);
    expect(r.data.projects).toEqual([]);
    expect(localStorage.getItem(`${STORAGE_KEY}:corrupt-backup`)).toBe('{not json');
  });

  it('tolerates missing collections', () => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ projects: [{ id: 'p', name: 'x', description: '', createdAt: '' }] }));
    const r = loadData(localStorage);
    expect(r.data.testCases).toEqual([]);
    expect(r.data.projects[0].modules).toEqual([]);
  });

  it('returns an error instead of throwing when storage is full', () => {
    const full = { setItem: () => { throw new Error('QuotaExceededError'); } } as unknown as Storage;
    expect(saveData(sampleData(), full)).toMatch(/storage is full/);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { sampleData, SAMPLE_PROJECT_ID, SAMPLE_PRD_ID } from '../src/data/sample';
import { deletePrd, deleteProject, saveProject, savePrd, saveTestCase } from '../src/store/operations';
import { buildGenerationPrompt, PRD_PROMPT_CHARS } from '../src/domain/generation';
import { textFromDocxXml, textFromHtml } from '../src/services/prdFile';
import { TABLES, diffData, fromRow } from '../src/store/remote';
import { diffActivity, describeEntry } from '../src/domain/activity';
import { parseData } from '../src/store/persistence';
import { handle, KEY_PATTERN, type Deps } from '../supabase/functions/deepseek/handler';
import { completedObjects } from '../src/domain/generation';
import { parseSse, streamGeneration } from '../src/services/ai';

const sse = (events: string[]) => events.map((e) => `data: ${e}\n\n`).join('');
const delta = (content: string, finish: string | null = null) => JSON.stringify({ choices: [{ delta: { content }, finish_reason: finish }] });
import type { AppData } from '../src/domain/types';

const ok = <T extends { ok: boolean }>(r: T) => {
  if (!r.ok) throw new Error(JSON.stringify((r as unknown as { errors: unknown }).errors));
  return r as Extract<T, { ok: true }>;
};

describe('PRDs', () => {
  it('saves a PRD with a ticket link and validates it', () => {
    const d = sampleData();
    const r = ok(savePrd(d, { projectId: SAMPLE_PROJECT_ID, title: '  Refunds ', ticketUrl: 'https://trello.com/c/abc', content: 'Shoppers can ask for a refund.\r\n' }));
    const prd = r.data.prds.find((p) => p.id === r.id)!;
    expect(prd).toMatchObject({ title: 'Refunds', ticketUrl: 'https://trello.com/c/abc', content: 'Shoppers can ask for a refund.' });

    const bad = savePrd(d, { projectId: SAMPLE_PROJECT_ID, title: '', content: '', ticketUrl: 'javascript:alert(1)' });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(['content', 'ticketUrl', 'title']);
    const dup = savePrd(d, { projectId: SAMPLE_PROJECT_ID, title: 'checkout – promo codes', content: 'x' });
    expect(dup.ok).toBe(false);
    expect(savePrd(d, { projectId: 'nope', title: 'A', content: 'x' }).ok).toBe(false);
  });

  it('links test cases to a PRD in the same project only, and keeps the link on edit', () => {
    const d = sampleData();
    const tc = d.testCases.find((t) => t.caseId === 'TC-CHK-002')!;
    expect(tc.prdId).toBe(SAMPLE_PRD_ID);
    // Editing without touching the field keeps the link; '' removes it.
    const kept = ok(saveTestCase(d, { id: tc.id, projectId: tc.projectId, caseId: tc.caseId, module: tc.module, feature: tc.feature, scenario: 'Renamed', steps: tc.steps, expectedResult: tc.expectedResult, priority: tc.priority, type: tc.type, status: tc.status }));
    expect(kept.data.testCases.find((t) => t.id === tc.id)!.prdId).toBe(SAMPLE_PRD_ID);
    const unlinked = ok(saveTestCase(d, { ...tc, prdId: '' }));
    expect(unlinked.data.testCases.find((t) => t.id === tc.id)!.prdId).toBeUndefined();

    const other = ok(saveProject(d, { name: 'Other', qaEngineer: 'QA', modules: [] }));
    const otherPrd = ok(savePrd(other.data, { projectId: other.id, title: 'Elsewhere', content: 'x' }));
    const wrong = saveTestCase(otherPrd.data, { ...tc, prdId: otherPrd.id });
    expect(wrong.ok).toBe(false);
  });

  it('deleting a PRD keeps its test cases, unlinked; deleting the project removes its PRDs', () => {
    const d = deletePrd(sampleData(), SAMPLE_PRD_ID);
    expect(d.prds).toHaveLength(0);
    expect(d.testCases.filter((t) => t.prdId)).toHaveLength(0);
    expect(d.testCases).toHaveLength(25);
    expect(deleteProject(sampleData(), SAMPLE_PROJECT_ID).prds).toHaveLength(0);
  });

  it('reads data saved before PRDs existed', () => {
    const { prds: _p, ...legacy } = sampleData();
    expect(parseData(JSON.stringify(legacy)).prds).toEqual([]);
  });

  it('syncs PRDs before test cases, and the test case link as an optional column', () => {
    const order = TABLES.map((t) => t.table);
    expect(order.indexOf('prds')).toBeLessThan(order.indexOf('test_cases'));
    const changes = diffData({ ...sampleData(), prds: [], testCases: [] } as AppData, sampleData(), 'u');
    const prdRow = changes.find((c) => c.table === 'prds')!.upserts[0];
    expect(prdRow).toMatchObject({ id: SAMPLE_PRD_ID, project_id: SAMPLE_PROJECT_ID, ticket_url: 'https://jira.example.com/browse/SHOP-120' });
    const caseRows = changes.find((c) => c.table === 'test_cases')!.upserts;
    expect(caseRows.filter((r) => r.prd_id === SAMPLE_PRD_ID)).toHaveLength(2);
    expect(caseRows.filter((r) => r.prd_id === null)).toHaveLength(23);
    const spec = TABLES.find((t) => t.table === 'test_cases')!;
    expect(fromRow(spec, { ...caseRows[0], prd_id: null }).prdId).toBeUndefined();
  });

  it('logs PRD changes in the activity log', () => {
    const before = sampleData();
    const after = ok(savePrd(before, { id: SAMPLE_PRD_ID, projectId: SAMPLE_PROJECT_ID, title: 'Checkout – Promo codes v2', content: 'Shorter' })).data;
    let n = 0;
    const [entry] = diffActivity(before, after, 'QA', '2026-12-22T10:00:00.000Z', () => String(++n));
    expect(entry).toMatchObject({ entity: 'prd', action: 'updated', label: 'Checkout – Promo codes v2' });
    expect(describeEntry(entry, after).details.join(' ')).toMatch(/Requirements text/);
  });
});

describe('generation prompt', () => {
  it('sends only the chosen PRD: no other PRDs or test cases', () => {
    let d = sampleData();
    d = ok(savePrd(d, { projectId: SAMPLE_PROJECT_ID, title: 'Wishlist', content: 'SECRET-OTHER-PRD wishlist rules' })).data;
    const { prompt, truncated } = buildGenerationPrompt(d, SAMPLE_PRD_ID, { count: 12, focus: 'Only percentage codes' });
    expect(truncated).toBe(false);
    expect(prompt).toContain('Only one code can be applied per order');
    expect(prompt).toContain('Stay strictly within the scope of the PRD');
    expect(prompt).toContain('Write up to 12 test cases');
    expect(prompt).toContain('Only percentage codes');
    expect(prompt).toContain('"Status": "Draft"');
    expect(prompt).not.toContain('SECRET-OTHER-PRD');
    // No existing test cases or other tickets are sent.
    for (const t of d.testCases) expect(prompt).not.toContain(t.scenario);
    expect(prompt).not.toContain('SHOP-120');
  });

  it('caps the count and truncates very long PRDs', () => {
    let d = sampleData();
    d = ok(savePrd(d, { projectId: SAMPLE_PROJECT_ID, title: 'Huge', content: 'a '.repeat(PRD_PROMPT_CHARS / 2 + 10) + 'TAIL' })).data;
    const id = d.prds.find((p) => p.title === 'Huge')!.id;
    const r = buildGenerationPrompt(d, id, { count: 500, status: 'Ready' });
    expect(r.truncated).toBe(true);
    expect(r.prompt).not.toContain('TAIL');
    expect(r.prompt).toContain('Write up to 30 test cases');
    expect(r.prompt).toContain('"Status": "Ready"');
  });
});

describe('PRD files', () => {
  it('reads Word paragraphs, bullets and entities', () => {
    const xml = '<w:document><w:body><w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Promo &amp; codes</w:t></w:r></w:p>'
      + '<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/></w:numPr></w:pPr><w:r><w:t xml:space="preserve">One code </w:t></w:r><w:r><w:t>per order</w:t></w:r></w:p><w:p/>'
      + '<w:p><w:r><w:t>Done</w:t></w:r></w:p></w:body></w:document>';
    expect(textFromDocxXml(xml)).toBe('Promo & codes\n- One code per order\n\nDone');
  });

  it('reads HTML pages', () => {
    expect(textFromHtml('<html><head><title>x</title></head><body><h1>Goal</h1><p>Apply a code</p><ul><li>One</li><li>Two</li></ul><script>bad()</script></body></html>'))
      .toBe('Goal\nApply a code\n\n- One\n- Two');
  });
});

describe('deepseek server function', () => {
  const setup = (key: string | null = 'sk-1234567890abcdefXYZ9') => {
    const store = { key };
    const calls: { url: string; body: Record<string, unknown>; auth: string }[] = [];
    const deps: Deps = {
      getUser: async (t) => (t === 'good' ? { id: 'u1' } : null),
      getKey: async () => store.key,
      keyInfo: async () => (store.key ? { hint: `sk-…${store.key.slice(-4)}`, updatedAt: 'now' } : null),
      saveKey: async (_u, k) => { store.key = k; },
      removeKey: async () => { store.key = null; },
      fetch: vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
        calls.push({ url: String(url), body: JSON.parse(String(init!.body)), auth: String((init!.headers as Record<string, string>).Authorization) });
        return new Response(sse([delta('{"testCases":'), delta('[]}', 'stop'), JSON.stringify({ choices: [], usage: { prompt_tokens: 10, completion_tokens: 5 } }), '[DONE]']), { status: 200 });
      }) as unknown as typeof fetch,
    };
    const raw = (body: unknown, token = 'good') =>
      handle(new Request('https://x/functions/v1/deepseek', { method: 'POST', headers: { Authorization: `Bearer ${token}` }, body: JSON.stringify(body) }), deps);
    const call = async (body: unknown, token = 'good') => {
      const res = await raw(body, token);
      return { status: res.status, body: (await res.json()) as Record<string, unknown> };
    };
    return { store, calls, deps, call, raw };
  };

  it('requires a signed-in user', async () => {
    const { call } = setup();
    expect((await call({ action: 'status' }, 'bad')).status).toBe(401);
  });

  it('saves, reports and removes the key without ever returning it', async () => {
    const { call, store, calls } = setup(null);
    expect((await call({ action: 'status' })).body).toEqual({ hasKey: false, hint: '', updatedAt: '' });
    expect((await call({ action: 'save-key', key: 'not a key' })).status).toBe(400);
    const saved = await call({ action: 'save-key', key: ' sk-abcdef1234567890wxyz ' });
    expect(saved.body).toEqual({ hasKey: true, hint: 'sk-…wxyz' });
    expect(store.key).toBe('sk-abcdef1234567890wxyz');
    expect(JSON.stringify((await call({ action: 'status' })).body)).not.toContain('abcdef');
    await call({ action: 'remove-key' });
    expect(store.key).toBeNull();
    // Saving a key never calls DeepSeek.
    expect(calls).toHaveLength(0);
    expect(KEY_PATTERN.test('sk-short')).toBe(false);
  });

  it('makes exactly one DeepSeek call per generation, with the stored key, and streams the reply back', async () => {
    const { raw, calls } = setup();
    const res = await raw({ action: 'generate', prompt: 'PRD text' });
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Type')).toMatch(/text\/event-stream/);
    const r = await streamGeneration(res);
    expect(r).toEqual({ content: '{"testCases":[]}', finishReason: 'stop', usage: { promptTokens: 10, completionTokens: 5 } });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.deepseek.com/chat/completions');
    expect(calls[0].auth).toBe('Bearer sk-1234567890abcdefXYZ9');
    expect(calls[0].body).toMatchObject({ model: 'deepseek-chat', stream: true, response_format: { type: 'json_object' } });
    expect((calls[0].body.messages as { role: string; content: string }[]).map((m) => m.role)).toEqual(['system', 'user']);
    expect(r.content).not.toContain('sk-1234');
  });

  it('explains missing keys and DeepSeek errors', async () => {
    const none = setup(null);
    expect((await none.call({ action: 'generate', prompt: 'x' })).body.error).toMatch(/Add your DeepSeek API key/);
    const s = setup();
    s.deps.fetch = (async () => new Response(JSON.stringify({ error: { message: 'Insufficient Balance' } }), { status: 402 })) as unknown as typeof fetch;
    const r = await s.call({ action: 'generate', prompt: 'x' });
    expect(r.status).toBe(502);
    expect(r.body.error).toMatch(/no balance/);
    expect((await s.call({ action: 'generate', prompt: '' })).status).toBe(400);
    expect((await s.call({ action: 'nope' })).status).toBe(400);
  });
});

describe('streaming progress', () => {
  it('reads server-sent events split across chunks, ignoring keep-alives', () => {
    const a = parseSse(': keep-alive\n\ndata: ' + delta('{"a"') + '\n\ndata: ' + delta(':1}').slice(0, 10));
    expect(a.chunks).toHaveLength(1);
    expect(a.done).toBe(false);
    const b = parseSse(a.rest + delta(':1}').slice(10) + '\n\ndata: [DONE]\n\n');
    expect(b.chunks[0].choices![0].delta!.content).toBe(':1}');
    expect(b.done).toBe(true);
  });

  it('reports the text as it grows and returns the whole reply', async () => {
    const enc = new TextEncoder();
    const parts = [`data: ${delta('{"testCases":[{"Test Scenario":"A"},')}\n\n`, `data: ${delta('{"Test Scenario":"B"}]}', 'stop')}\n\ndata: [DONE]\n\n`];
    const body = new ReadableStream<Uint8Array>({ start(c) { for (const p of parts) c.enqueue(enc.encode(p)); c.close(); } });
    const seen: number[] = [];
    const r = await streamGeneration(new Response(body), (p) => seen.push(completedObjects(p.text).length));
    expect(seen).toEqual([1, 2]);
    expect(r.finishReason).toBe('stop');
    expect(completedObjects(r.content).map((x) => x['Test Scenario'])).toEqual(['A', 'B']);
  });

  it('finds finished test cases in a reply that is still arriving or was cut off', () => {
    const partial = '{"testCases": [{"Test Scenario": "Has a } brace and \\"quote\\"", "Test Steps": "1. x"}, {"Test Scenario": "Second"}, {"Test Scen';
    expect(completedObjects(partial).map((r) => r['Test Scenario'])).toEqual(['Has a } brace and "quote"', 'Second']);
    expect(completedObjects('{"testCases": [')).toEqual([]);
    expect(completedObjects('no json')).toEqual([]);
  });
});

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CaseStatus, Prd } from '../../domain/types';
import { safeLink, type ValidationErrors } from '../../domain/validation';
import { ticketLabel } from '../../domain/tickets';
import { GENERATED_STATUSES, MAX_GENERATE, PRD_PROMPT_CHARS, buildGenerationPrompt, completedObjects } from '../../domain/generation';
import { rowsFromText, type RawRow } from '../../domain/importCases';
import { deletePrd, savePrd } from '../../store/operations';
import { PRD_ACCEPT, readPrdFile } from '../../services/prdFile';
import type { KeyStatus } from '../../services/ai';
import { ConfirmDelete, Empty, Field, Modal, TextInput } from '../components';
import { ImportCases, type Source } from '../ImportCases';
import { CaseForm } from './TestCases';
import { useStore } from '../store';
import type { NavTarget } from '../App';

const fmtDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** PRDs kept with the project, and DeepSeek generation of test cases within a PRD's scope. */
export function Requirements({ navigate }: { navigate: (t: NavTarget) => void }) {
  const { data, project, projectId, update } = useStore();
  const prds = useMemo(() => data.prds.filter((p) => p.projectId === projectId).sort((a, b) => a.title.localeCompare(b.title)), [data.prds, projectId]);
  const linked = (id: string) => data.testCases.filter((t) => t.prdId === id);
  const [editing, setEditing] = useState<Partial<Prd> | null>(null);
  const [viewing, setViewing] = useState<string | null>(null);
  const [generating, setGenerating] = useState<string | null>(null);
  const [review, setReview] = useState<{ prdId: string; source?: Source } | null>(null);
  const [writing, setWriting] = useState<string | null>(null);
  const [key, setKey] = useState<KeyStatus | null>(null);

  const viewed = data.prds.find((p) => p.id === viewing);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Requirements (PRDs)</h1>
          <p className="muted">{prds.length} PRD{prds.length === 1 ? '' : 's'} in {project?.name}. Add test cases for a PRD however you like: write them yourself, upload a file, or (optionally) generate them with DeepSeek from that PRD only.</p>
        </div>
        <div className="actions">
          <button className="btn primary" onClick={() => setEditing({ projectId })}>+ Add PRD</button>
        </div>
      </header>

      <AiKeyPanel status={key} onStatus={setKey} />

      {prds.length === 0 ? (
        <Empty title="No PRDs yet">Add the PRD (requirements) for a feature, with a link to its ticket, then generate test cases from it.</Empty>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>PRD</th><th>Ticket</th><th>Test cases</th><th>Updated</th><th /></tr></thead>
            <tbody>
              {prds.map((p) => {
                const link = safeLink(p.ticketUrl);
                return (
                  <tr key={p.id}>
                    <td><button className="link" onClick={() => setViewing(p.id)}>{p.title}</button><div className="muted small">{p.content.length.toLocaleString()} characters</div></td>
                    <td>{link ? <a href={link} target="_blank" rel="noopener noreferrer">{ticketLabel(link)} ↗</a> : <span className="muted">—</span>}</td>
                    <td>{linked(p.id).length}</td>
                    <td className="muted">{fmtDate(p.updatedAt)}</td>
                    <td className="row-actions">
                      <AddCasesButtons onWrite={() => setWriting(p.id)} onUpload={() => setReview({ prdId: p.id })} onGenerate={() => setGenerating(p.id)} />
                      <button className="btn small ghost" onClick={() => setEditing(p)}>Edit PRD</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && <PrdForm initial={editing} onClose={() => setEditing(null)} />}
      {viewed && (
        <Modal
          title={viewed.title}
          size="lg"
          onClose={() => setViewing(null)}
          footer={
            <>
              <ConfirmDelete what={`"${viewed.title}"`} onConfirm={() => { update((d) => deletePrd(d, viewed.id), 'PRD deleted; its test cases were kept'); setViewing(null); }} />
              <span className="spacer" />
              <button className="btn" onClick={() => { setEditing(viewed); setViewing(null); }}>Edit PRD</button>
              <AddCasesButtons
                onWrite={() => { setWriting(viewed.id); setViewing(null); }}
                onUpload={() => { setReview({ prdId: viewed.id }); setViewing(null); }}
                onGenerate={() => { setGenerating(viewed.id); setViewing(null); }}
              />
            </>
          }
        >
          {safeLink(viewed.ticketUrl) && <p>Ticket: <a href={safeLink(viewed.ticketUrl)} target="_blank" rel="noopener noreferrer">{ticketLabel(viewed.ticketUrl)} ↗</a></p>}
          <div className="prd-text">{viewed.content}</div>
          <h3 style={{ marginTop: 16 }}>Test cases for this PRD ({linked(viewed.id).length})</h3>
          {linked(viewed.id).length === 0 ? (
            <p className="muted">None yet. Write them, upload them, or generate them. An existing test case can also be linked to this PRD when you edit it.</p>
          ) : (
            <ul className="plain-list">
              {linked(viewed.id).map((t) => (
                <li key={t.id}><button className="link mono" onClick={() => navigate({ page: 'cases', caseId: t.id })}>{t.caseId}</button> {t.scenario} <span className="muted small">· {t.status}</span></li>
              ))}
            </ul>
          )}
        </Modal>
      )}
      {generating && (
        <GenerateDialog
          prdId={generating}
          keyStatus={key}
          onClose={() => setGenerating(null)}
          onGenerated={(source) => { setReview({ prdId: generating, source }); setGenerating(null); }}
        />
      )}
      {review && (
        <ImportCases
          initial={review.source}
          prdId={review.prdId}
          onClose={() => setReview(null)}
          // Generated cases: Next goes to the Overview to start testing. Uploads go back to the PRD.
          onDone={() => (review.source ? navigate({ page: 'overview' }) : setViewing(review.prdId))}
        />
      )}
      {writing && (
        <CaseForm
          initial={{ projectId, prdId: writing, status: 'Ready', priority: 'Medium', type: 'Functional' }}
          onClose={() => setWriting(null)}
          onSaved={() => { setViewing(writing); setWriting(null); }}
        />
      )}
    </div>
  );
}

/** The three ways to add test cases for a PRD; generating is just one option. */
function AddCasesButtons({ onWrite, onUpload, onGenerate }: { onWrite: () => void; onUpload: () => void; onGenerate: () => void }) {
  return (
    <span className="add-cases" role="group" aria-label="Add test cases">
      <button className="btn small" onClick={onWrite} title="Write a test case for this PRD yourself">+ Write</button>
      <button className="btn small" onClick={onUpload} title="Upload test cases (CSV, Excel or JSON) for this PRD">⇪ Upload</button>
      <button className="btn small primary" onClick={onGenerate} title="Optional: let DeepSeek draft test cases from this PRD only">✦ Generate</button>
    </span>
  );
}

function PrdForm({ initial, onClose }: { initial: Partial<Prd>; onClose: () => void }) {
  const { apply } = useStore();
  const [title, setTitle] = useState(initial.title ?? '');
  const [ticketUrl, setTicketUrl] = useState(initial.ticketUrl ?? '');
  const [content, setContent] = useState(initial.content ?? '');
  const [errors, setErrors] = useState<ValidationErrors>({});
  const [reading, setReading] = useState(false);

  const loadFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    try {
      const text = await readPrdFile(file);
      if (!text.trim()) throw new Error('no text found');
      setContent(text);
      if (!title.trim()) setTitle(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
      setErrors((e) => ({ ...e, content: '' }));
    } catch (err) {
      setErrors((e) => ({ ...e, content: `Could not read ${file.name}: ${(err as Error).message}` }));
    } finally {
      setReading(false);
    }
  };

  const submit = () => {
    const r = apply((d) => savePrd(d, { ...initial, title, ticketUrl, content }), initial.id ? 'PRD updated' : 'PRD added');
    if (r.errors) return setErrors(r.errors);
    onClose();
  };

  return (
    <Modal
      title={initial.id ? 'Edit PRD' : 'Add PRD'}
      size="lg"
      onClose={onClose}
      footer={<><button className="btn ghost" onClick={onClose}>Cancel</button><button className="btn primary" onClick={submit}>{initial.id ? 'Save PRD' : 'Add PRD'}</button></>}
    >
      <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <TextInput label="Title" value={title} onChange={setTitle} error={errors.title} required wide placeholder="e.g. Checkout – Promo codes" />
        <TextInput label="Ticket link" value={ticketUrl} onChange={setTicketUrl} error={errors.ticketUrl} wide placeholder="https://… (Jira, Trello, Linear, Confluence, Notion…)" hint="Optional. Opens the ticket or page the PRD comes from." />
        <Field label="Requirements text" required error={errors.content || undefined} wide hint={`Paste the PRD, or load it from a file (${PRD_ACCEPT.replace(/,/g, ', ')}). For a PDF, copy its text and paste it here. ${content.length.toLocaleString()} characters.`}>
          {(id) => (
            <>
              <textarea id={id} rows={16} value={content} onChange={(e) => setContent(e.target.value)} aria-invalid={!!errors.content} placeholder="Goal, user stories, requirements, acceptance criteria, what is out of scope…" />
              <label className="btn small file-btn" style={{ marginTop: 6 }}>
                {reading ? 'Reading…' : 'Load from file'}
                <input type="file" accept={PRD_ACCEPT} aria-label="PRD file" hidden onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ''; }} />
              </label>
            </>
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

/** The DeepSeek key, kept on the server: the app only ever sees its last four characters. */
function AiKeyPanel({ status, onStatus }: { status: KeyStatus | null; onStatus: (s: KeyStatus) => void }) {
  const { ai, notify } = useStore();
  const [value, setValue] = useState('');
  const [replacing, setReplacing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!ai) return;
    let live = true;
    ai.status().then((s) => live && onStatus(s), (e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [ai, onStatus]);

  if (!ai) {
    return <div className="ai-panel muted">🔑 Generating test cases with DeepSeek needs you to be signed in: your DeepSeek key is stored on the server, never in this browser.</div>;
  }

  const run = async (fn: () => Promise<KeyStatus>, message: string) => {
    setBusy(true);
    setError(undefined);
    try {
      onStatus(await fn());
      setValue('');
      setReplacing(false);
      notify(message);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="ai-panel">
      <strong>🔑 DeepSeek API key</strong>{' '}
      {status?.hasKey && !replacing ? (
        <>
          <span className="mono">{status.hint}</span> <span className="muted small">saved on the server</span>
          <button className="btn small ghost" onClick={() => setReplacing(true)}>Replace</button>
          <button className="btn small ghost" disabled={busy} onClick={() => run(() => ai.removeKey(), 'DeepSeek key removed')}>Remove</button>
        </>
      ) : status ? (
        <form className="inline-form" onSubmit={(e) => { e.preventDefault(); run(() => ai.saveKey(value), 'DeepSeek key saved'); }}>
          <input type="password" autoComplete="off" aria-label="DeepSeek API key" placeholder="sk-…" value={value} onChange={(e) => setValue(e.target.value)} />
          <button className="btn small primary" disabled={busy || !value.trim()}>Save key</button>
          {replacing && <button type="button" className="btn small ghost" onClick={() => setReplacing(false)}>Cancel</button>}
          <span className="muted small">Stored on the server and only used to generate test cases. Get one at platform.deepseek.com.</span>
        </form>
      ) : !error && <span className="muted">Checking…</span>}
      {error && <div className="form-error" role="alert">{error}</div>}
    </div>
  );
}

const stripIds = (rows: RawRow[]) =>
  rows.map((row) => Object.fromEntries(Object.entries(row).filter(([k]) => !/^\s*(test\s*)?case\s*id\s*$|^\s*id\s*$/i.test(k))));

const scenarioOf = (row: RawRow) => String(row['Test Scenario'] ?? row.Scenario ?? row.scenario ?? row.Title ?? '').trim();

function GenerateDialog({ prdId, keyStatus, onClose, onGenerated }: { prdId: string; keyStatus: KeyStatus | null; onClose: () => void; onGenerated: (s: Source) => void }) {
  const { data, ai } = useStore();
  const prd = data.prds.find((p) => p.id === prdId)!;
  const [count, setCount] = useState(20);
  const [status, setStatus] = useState<CaseStatus>('Draft');
  const [focus, setFocus] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [text, setText] = useState('');
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(0);
  const abort = useRef<AbortController | null>(null);
  const latest = useRef('');
  // Set on mount (not only initially): React's development mode mounts twice, and a
  // flag left false would throw away DeepSeek's reply.
  const open = useRef(false);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
      abort.current?.abort();
    };
  }, []);
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [busy]);

  const built = useMemo(() => buildGenerationPrompt(data, prdId, { count, focus, status }), [data, prdId, count, focus, status]);
  const ready = !!ai && !!keyStatus?.hasKey;
  const written = useMemo(() => completedObjects(text), [text]);
  const seconds = startedAt ? Math.max(0, Math.round(((now || startedAt) - startedAt) / 1000)) : 0;

  const finish = (rows: RawRow[]) => onGenerated({ name: `${prd.title} · generated by DeepSeek`, rows: stripIds(rows), firstLine: 1 });

  const generate = async () => {
    if (!ai) return;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    setError(undefined);
    setText('');
    latest.current = '';
    setStartedAt(Date.now());
    setNow(Date.now());
    try {
      const r = await ai.generate(built.prompt, { signal: controller.signal, onProgress: (p) => {
        latest.current = p.text;
        if (open.current) setText(p.text);
      } });
      if (!open.current) return;
      let rows: RawRow[] = [];
      try {
        rows = rowsFromText(r.content);
      } catch {
        rows = [];
      }
      // A reply that was cut off still has its finished test cases.
      if (!rows.length) rows = completedObjects(r.content);
      if (!rows.length) {
        throw new Error(r.finishReason === 'length'
          ? 'DeepSeek\'s reply was cut off before it finished. Ask for fewer test cases and try again.'
          : 'DeepSeek\'s reply had no test cases in it. Try again.');
      }
      finish(rows);
    } catch (e) {
      if (!open.current) return;
      if ((e as Error).name === 'AbortError') {
        // Stopped by the user: keep whatever was finished.
        const sofar = completedObjects(latest.current);
        if (sofar.length) return finish(sofar);
        setError('Stopped.');
      } else {
        setError((e as Error).message);
      }
    } finally {
      abort.current = null;
      if (open.current) setBusy(false);
    }
  };

  const target = Math.max(written.length, count);
  const phase = !busy ? '' : !text ? 'Sending the PRD to DeepSeek…' : `Writing test cases: ${written.length} done`;

  return (
    <Modal
      title={`Generate test cases · ${prd.title}`}
      size="lg"
      onClose={onClose}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>{busy ? 'Close' : 'Cancel'}</button>
          {busy ? (
            <button className="btn" onClick={() => abort.current?.abort()}>{written.length ? `Stop and review ${written.length}` : 'Stop'}</button>
          ) : (
            <button className="btn primary" disabled={!ready} onClick={generate}>Generate with DeepSeek</button>
          )}
        </>
      }
    >
      {busy ? (
        <div className="gen-progress" role="status" aria-live="polite">
          <div className="gen-head">
            <strong>{phase}</strong>
            <span className="muted">{seconds}s</span>
          </div>
          <div className="gen-bar" aria-hidden="true">
            <span className={text ? '' : 'indeterminate'} style={text ? { width: `${Math.min(100, (written.length / target) * 100)}%` } : undefined} />
          </div>
          <p className="muted small">Up to {count} test cases. They appear below as DeepSeek writes them; you review them all before anything is added.</p>
          {written.length > 0 && (
            <ol className="gen-list">
              {written.map((r, i) => <li key={i}>{scenarioOf(r) || `Test case ${i + 1}`}</li>)}
            </ol>
          )}
        </div>
      ) : (
      <>
      <p className="muted">
        One request is sent to DeepSeek with this PRD only. No other PRDs, tickets or test cases from your workspace are sent. When the reply comes back, generation stops, and you review the test cases before they are added.
      </p>
      <div className="form-grid">
        <Field label="Number of test cases (up to)" hint={`1 to ${MAX_GENERATE}. A small PRD gets fewer: DeepSeek is told never to go beyond its scope.`}>
          {(id) => <input id={id} type="number" min={1} max={MAX_GENERATE} value={count} onChange={(e) => setCount(Math.max(1, Math.min(MAX_GENERATE, Number(e.target.value) || 1)))} />}
        </Field>
        <Field label="Save them as" hint="Draft until someone has reviewed them, or Ready to run straight away.">
          {(id) => (
            <select id={id} value={status} onChange={(e) => setStatus(e.target.value as CaseStatus)}>
              {GENERATED_STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          )}
        </Field>
        <Field label="Extra instructions (optional)" wide hint="These can narrow the work (e.g. “only the refund flow”, “include API cases”) but never widen it beyond the PRD.">
          {(id) => <textarea id={id} rows={3} value={focus} onChange={(e) => setFocus(e.target.value)} />}
        </Field>
      </div>
      {built.truncated && <div className="form-error">This PRD is long: only its first {PRD_PROMPT_CHARS.toLocaleString()} characters will be sent. Split it into smaller PRDs to cover the rest.</div>}
      <details style={{ marginTop: 10 }}>
        <summary>See exactly what will be sent</summary>
        <textarea className="prompt-box" readOnly value={built.prompt} aria-label="Prompt sent to DeepSeek" style={{ marginTop: 8 }} />
      </details>
      {!ai && <div className="form-error" role="alert">Sign in to generate test cases.</div>}
      {ai && keyStatus && !keyStatus.hasKey && <div className="form-error" role="alert">Save your DeepSeek API key on the Requirements page first.</div>}
      </>
      )}
      {error && <div className="form-error" role="alert">{error}</div>}
    </Modal>
  );
}

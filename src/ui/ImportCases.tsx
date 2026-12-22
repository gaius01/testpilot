import { useMemo, useState } from 'react';
import {
  IMPORT_COLUMNS,
  aiPrompt,
  describeErrors,
  prepareImport,
  rowsFromText,
  templateCsv,
  type RawRow,
} from '../domain/importCases';
import { isValid } from '../domain/validation';
import { importTestCases, saveProject, type OpResult } from '../store/operations';
import { IMPORT_ACCEPT, readImportFile } from '../services/importFile';
import { Badge, Modal, downloadBlob } from './components';
import { useStore } from './store';

const NEW_PROJECT = '__new-project__';

interface Source {
  name: string;
  rows: RawRow[];
  /** Line number of the first record: 2 under a header row, 1 for a JSON list. */
  firstLine: number;
}

const projectNameFromFile = (file: string) =>
  file.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();

/**
 * Upload or paste test cases (CSV, Excel, JSON, or an AI tool's reply), preview
 * them with any problems highlighted, then import into this or a new project.
 */
export function ImportCases({ startNew, onClose, onDone }: { startNew?: boolean; onClose: () => void; onDone?: (projectId: string) => void }) {
  const { data, project, projectId, apply, setProjectId, notify } = useStore();
  const [source, setSource] = useState<Source | null>(null);
  const [pasted, setPasted] = useState('');
  const [readError, setReadError] = useState<string>();
  const [reading, setReading] = useState(false);
  const [skip, setSkip] = useState<Set<number>>(new Set());
  const [toNew, setToNew] = useState(startNew || !project);
  const [newName, setNewName] = useState('');
  const [qaEngineer, setQaEngineer] = useState(project?.qaEngineer ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [dragOver, setDragOver] = useState(false);
  const [showPrompt, setShowPrompt] = useState(false);

  const targetId = toNew ? NEW_PROJECT : projectId;
  const preview = useMemo(
    () => (source ? prepareImport(data, targetId, source.rows, source.firstLine, skip) : null),
    [data, targetId, source, skip],
  );

  const load = (s: Source) => {
    if (!s.rows.length) {
      setReadError(`No test cases found in ${s.name}. The first row must be the column headings.`);
      return;
    }
    setReadError(undefined);
    setSkip(new Set());
    setErrors({});
    setSource(s);
    if (!newName) setNewName(s.name === 'Pasted text' ? '' : projectNameFromFile(s.name));
  };

  const readFile = async (file: File | undefined) => {
    if (!file) return;
    setReading(true);
    try {
      const rows = await readImportFile(file);
      load({ name: file.name, rows, firstLine: /\.json$/i.test(file.name) ? 1 : 2 });
    } catch (err) {
      setReadError(`Could not read ${file.name}: ${(err as Error).message}`);
    } finally {
      setReading(false);
    }
  };

  const readPasted = () => {
    try {
      const rows = rowsFromText(pasted);
      load({ name: 'Pasted text', rows, firstLine: /^\s*(```[a-z]*\s*)?[[{]/i.test(pasted) ? 1 : 2 });
    } catch (err) {
      setReadError((err as Error).message);
    }
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(aiPrompt());
      notify('AI prompt copied: paste it into your AI tool and add your requirements at the end');
    } catch {
      setShowPrompt(true);
    }
  };

  const runImport = () => {
    if (!preview) return;
    const inputs = preview.valid.map((r) => r.input);
    const count = `${inputs.length} test case${inputs.length === 1 ? '' : 's'}`;
    const r = toNew
      ? apply((d): OpResult => {
          const p = saveProject(d, { name: newName, qaEngineer, description: `Imported from ${source!.name}`, modules: [] });
          if (!p.ok) return p;
          const imported = importTestCases(p.data, p.id, inputs);
          return imported.ok ? { ...imported, id: p.id } : imported;
        }, `Created "${newName.trim()}" with ${count}`)
      : apply((d) => importTestCases(d, projectId, inputs), `Imported ${count} into ${project?.name}`);
    if (r.errors) return setErrors(r.errors);
    if (r.id) setProjectId(r.id);
    onDone?.(r.id!);
    onClose();
  };

  const invalid = preview ? preview.rows.length - preview.valid.length : 0;
  const adjusted = preview ? preview.valid.filter((r) => r.warnings.length || r.generatedId).length : 0;

  const footer = source ? (
    <>
      <button className="btn ghost" onClick={() => { setSource(null); setSkip(new Set()); }}>← Choose another file</button>
      <span className="spacer" />
      <button className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" disabled={!preview?.valid.length || (toNew && (!newName.trim() || !qaEngineer.trim()))} onClick={runImport}>
        Import {preview?.valid.length ?? 0} test case{preview?.valid.length === 1 ? '' : 's'}
      </button>
    </>
  ) : (
    <button className="btn ghost" onClick={onClose}>Cancel</button>
  );

  return (
    <Modal title={source ? `Import preview · ${source.name}` : 'Import test cases'} onClose={onClose} size="lg" footer={footer}>
      {!source ? (
        <div className="import-steps">
          <section className="import-step">
            <h3>1. Generate test cases with AI (optional)</h3>
            <p className="muted">Copy the prompt into ChatGPT, Claude, Gemini or Copilot, add your requirements, user story or PRD at the end, and paste the reply below. You can also fill in the template in Excel or Google Sheets.</p>
            <div className="actions">
              <button className="btn" onClick={copyPrompt}>Copy AI prompt</button>
              <button className="btn" onClick={() => setShowPrompt((v) => !v)}>{showPrompt ? 'Hide prompt' : 'Show prompt'}</button>
              <button className="btn" onClick={() => downloadBlob(templateCsv(), 'testpilot-test-case-template.csv', 'text/csv')}>Download CSV template</button>
            </div>
            {showPrompt && <textarea className="prompt-box" readOnly value={aiPrompt()} aria-label="AI prompt" onFocus={(e) => e.currentTarget.select()} style={{ marginTop: 10 }} />}
            <details style={{ marginTop: 10 }}>
              <summary>Columns TestPilot reads</summary>
              <table className="table compact columns-table" style={{ marginTop: 8 }}>
                <tbody>
                  {IMPORT_COLUMNS.map((c) => (
                    <tr key={c.field}><td>{c.header}{c.required ? ' *' : ''}</td><td>{c.help}</td></tr>
                  ))}
                </tbody>
              </table>
              <p className="hint">* required. Headings are matched loosely (e.g. “Steps”, “Expected”, “Title” also work), and extra columns are ignored.</p>
            </details>
          </section>

          <section className="import-step">
            <h3>2. Upload a file or paste</h3>
            <label
              className={`dropzone${dragOver ? ' over' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => { e.preventDefault(); setDragOver(false); readFile(e.dataTransfer.files[0]); }}
            >
              <input type="file" accept={IMPORT_ACCEPT} aria-label="Test case file" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ''; }} />
              <strong>{reading ? 'Reading…' : 'Choose a file or drop it here'}</strong>
              <span className="muted small">CSV, Excel (.xlsx) or JSON. A TestPilot test case export works too.</span>
            </label>
            <textarea
              className="paste-box"
              placeholder="…or paste the AI's reply (JSON or CSV), or rows copied from a spreadsheet"
              aria-label="Paste test cases"
              value={pasted}
              onChange={(e) => setPasted(e.target.value)}
            />
            <button className="btn" disabled={!pasted.trim()} onClick={readPasted}>Read pasted text</button>
          </section>
          {readError && <div className="form-error" role="alert">{readError}</div>}
        </div>
      ) : preview && (
        <>
          <div className="import-target" role="radiogroup" aria-label="Import into">
            <strong>Import into:</strong>
            {project && (
              <label className="check"><input type="radio" checked={!toNew} onChange={() => setToNew(false)} /> Current project ({project.name})</label>
            )}
            <label className="check"><input type="radio" checked={toNew} onChange={() => setToNew(true)} /> New project</label>
            {toNew && (
              <>
                <input type="text" aria-label="New project name" placeholder="Project name" value={newName} onChange={(e) => setNewName(e.target.value)} />
                <input type="text" aria-label="QA engineer" placeholder="QA engineer" value={qaEngineer} onChange={(e) => setQaEngineer(e.target.value)} />
              </>
            )}
          </div>
          {(errors.name || errors.qaEngineer || errors.file || errors.projectId) && <div className="form-error" role="alert">{errors.name ?? errors.qaEngineer ?? errors.file ?? errors.projectId}</div>}
          {preview.missingColumns.length > 0 && (
            <div className="form-error" role="alert">
              Missing column{preview.missingColumns.length > 1 ? 's' : ''}: {preview.missingColumns.join(', ')}. Check the headings in the first row.
            </div>
          )}

          <div className="import-summary">
            <span className="ok">{preview.valid.length} ready to import</span>
            {invalid > 0 && <span className="bad">{invalid} with problems (will be skipped)</span>}
            {adjusted > 0 && <span className="muted">{adjusted} adjusted automatically</span>}
            {skip.size > 0 && <button className="btn ghost small" onClick={() => setSkip(new Set())}>Restore {skip.size} removed row{skip.size > 1 ? 's' : ''}</button>}
            {preview.unknownColumns.length > 0 && <span className="muted small">Ignored columns: {preview.unknownColumns.join(', ')}</span>}
          </div>

          <div className="table-wrap">
            <table className="table compact import-table">
              <thead><tr><th>Row</th><th>ID</th><th>Module</th><th>Scenario</th><th>Priority</th><th>Type</th><th>Notes</th><th /></tr></thead>
              <tbody>
                {preview.rows.map((r) => {
                  const bad = !isValid(r.errors);
                  return (
                    <tr key={r.index} className={bad ? 'row-error' : ''}>
                      <td className="muted">{r.line}</td>
                      <td className="mono">{r.input.caseId || <span className="muted">—</span>}</td>
                      <td>{r.input.module}</td>
                      <td className="wrap">{r.input.scenario}</td>
                      <td><Badge value={r.input.priority!} /></td>
                      <td>{r.input.type}</td>
                      <td className="issues">
                        {bad && <div className="issue-error">{describeErrors(r.errors)}</div>}
                        {r.generatedId && <div className="issue-warn">ID generated</div>}
                        {r.warnings.map((w) => <div key={w} className="issue-warn">{w}</div>)}
                      </td>
                      <td><button className="icon-btn" aria-label={`Remove row ${r.line}`} title="Don't import this row" onClick={() => setSkip((s) => new Set(s).add(r.index))}>×</button></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="hint">After importing, every test case can be opened and edited like one you typed in.</p>
        </>
      )}
    </Modal>
  );
}

import { useState } from 'react';
import type { Defect } from '../domain/types';
import { addDefectRemark } from '../store/operations';
import { TextArea, TextInput } from './components';
import { useStore } from './store';

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** A defect's signed remarks, with a form to add one. */
export function DefectRemarks({ defect }: { defect: Defect }) {
  const { project, apply } = useStore();
  const [adding, setAdding] = useState(false);
  const [text, setText] = useState('');
  const [by, setBy] = useState(project?.qaEngineer ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const submit = () => {
    const r = apply((d) => addDefectRemark(d, defect.id, { text, by }), 'Remark added');
    if (r.errors) return setErrors(r.errors);
    setText('');
    setErrors({});
    setAdding(false);
  };

  return (
    <section className="remarks" aria-label="Remarks">
      <h3>Remarks ({defect.remarks.length})</h3>
      {defect.remarks.length === 0 && !adding && <p className="muted small">No remarks yet.</p>}
      <ul className="remark-list">
        {defect.remarks.map((r, i) => (
          <li key={`${r.at}-${i}`}>
            <div className="remark-meta"><b>{r.by}</b> · {fmt(r.at)}{r.context && <span className="tag ok">{r.context}</span>}</div>
            <div className="remark-text">{r.text}</div>
          </li>
        ))}
      </ul>
      {adding ? (
        <form className="form-grid" onSubmit={(e) => { e.preventDefault(); submit(); }} noValidate>
          <TextArea label="Remark" value={text} onChange={setText} error={errors.remark} required rows={2} placeholder="e.g. Approved for release by the product owner" />
          <TextInput label="Your name" value={by} onChange={setBy} error={errors.by} required hint="The remark is signed with this name." />
          <div className="form-actions wide">
            <button type="button" className="btn ghost" onClick={() => { setAdding(false); setErrors({}); }}>Cancel</button>
            <button type="submit" className="btn primary">Add remark</button>
          </div>
        </form>
      ) : (
        <button className="btn small" onClick={() => setAdding(true)}>+ Add remark</button>
      )}
    </section>
  );
}

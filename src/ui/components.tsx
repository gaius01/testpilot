import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { evidenceLimit, formatBytes } from '../domain/validation';
import { describeError } from '../store/remote';
import { useStore } from './store';
import type { Attachment } from '../domain/types';

export function Field({
  label, error, required, hint, children, wide,
}: { label: string; error?: string; required?: boolean; hint?: string; children: (id: string) => ReactNode; wide?: boolean }) {
  const id = useId();
  return (
    <div className={`field${wide ? ' wide' : ''}${error ? ' has-error' : ''}`}>
      <label htmlFor={id}>
        {label}
        {required && <span className="req" aria-hidden="true"> *</span>}
      </label>
      {children(id)}
      {hint && !error && <div className="hint">{hint}</div>}
      {error && <div className="error" role="alert">{error}</div>}
    </div>
  );
}

export function TextInput({ label, value, onChange, error, required, placeholder, wide, hint }: {
  label: string; value: string; onChange: (v: string) => void; error?: string; required?: boolean; placeholder?: string; wide?: boolean; hint?: string;
}) {
  return (
    <Field label={label} error={error} required={required} wide={wide} hint={hint}>
      {(id) => <input id={id} value={value} placeholder={placeholder} aria-invalid={!!error} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export function TextArea({ label, value, onChange, error, required, rows = 3, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; error?: string; required?: boolean; rows?: number; placeholder?: string;
}) {
  return (
    <Field label={label} error={error} required={required} wide>
      {(id) => <textarea id={id} rows={rows} value={value} placeholder={placeholder} aria-invalid={!!error} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

export function Select<T extends string>({ label, value, options, onChange, error, required, placeholder }: {
  label: string; value: T | ''; options: readonly T[]; onChange: (v: T) => void; error?: string; required?: boolean; placeholder?: string;
}) {
  return (
    <Field label={label} error={error} required={required}>
      {(id) => (
        <select id={id} value={value} aria-invalid={!!error} onChange={(e) => onChange(e.target.value as T)}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      )}
    </Field>
  );
}

/** Compact select used in filter bars. */
export function FilterSelect({ label, value, options, onChange }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void }) {
  return (
    <label className="filter">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} aria-label={label}>
        <option value="">All</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    </label>
  );
}

export function Badge({ value }: { value: string }) {
  return <span className={`badge b-${value.toLowerCase().replace(/[^a-z]+/g, '-')}`}>{value}</span>;
}

export function Credit() {
  return <footer className="credit">Developed by Gaius Isaac</footer>;
}

export function Modal({ title, onClose, children, footer, size }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'lg' | 'xl' }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input, textarea, select, button')?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal${size ? ` modal-${size}` : ''}`} role="dialog" aria-modal="true" aria-label={title} ref={ref}>
        <header className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">×</button>
        </header>
        <div className="modal-body">{children}</div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="empty">
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}

export function ConfirmDelete({ label, onConfirm, what }: { label?: string; onConfirm: () => void; what: string }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <button className="btn danger ghost" onClick={() => setAsking(true)}>{label ?? 'Delete'}</button>;
  return (
    <span className="confirm">
      Delete {what}?
      <button className="btn danger" onClick={onConfirm}>Yes, delete</button>
      <button className="btn ghost" onClick={() => setAsking(false)}>Cancel</button>
    </span>
  );
}

export function readFileAsAttachment(file: File): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ name: file.name, type: file.type || 'application/octet-stream', size: file.size, dataUrl: String(reader.result) });
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function EvidenceInput({ value, onChange, error }: { value?: Attachment; onChange: (a?: Attachment) => void; error?: string }) {
  const { uploadEvidence } = useStore();
  const [localError, setLocalError] = useState<string>();
  const [uploading, setUploading] = useState(false);
  const limit = evidenceLimit(Boolean(uploadEvidence));
  const where = uploadEvidence ? 'stored securely in your account' : 'stored in this browser';
  return (
    <Field label="Evidence attachment" error={error ?? localError} hint={`Screenshot, log or file up to ${formatBytes(limit)} (${where})`} wide>
      {(id) => (
        <div className="evidence">
          {value ? (
            <span className="chip">
              <EvidenceLink a={value} />
              <button type="button" className="icon-btn" aria-label="Remove evidence" onClick={() => onChange(undefined)}>×</button>
            </span>
          ) : uploading ? (
            <span className="muted">Uploading…</span>
          ) : (
            <input
              id={id}
              type="file"
              accept="image/*,.txt,.log,.json,.pdf,.har"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (!f) return;
                if (f.size > limit) {
                  setLocalError(`"${f.name}" is ${formatBytes(f.size)} – the limit is ${formatBytes(limit)}`);
                  return;
                }
                setLocalError(undefined);
                if (!uploadEvidence) return onChange(await readFileAsAttachment(f));
                setUploading(true);
                try {
                  onChange(await uploadEvidence(f));
                } catch (err) {
                  setLocalError(`Upload failed: ${describeError(err)}`);
                } finally {
                  setUploading(false);
                }
              }}
            />
          )}
        </div>
      )}
    </Field>
  );
}

export function EvidenceLink({ a }: { a: Attachment }) {
  const { openEvidence } = useStore();
  const title = `${a.name} (${formatBytes(a.size)})`;
  if (a.dataUrl) {
    return (
      <a href={a.dataUrl} download={a.name} target="_blank" rel="noreferrer" title={title}>
        📎 {a.name}
      </a>
    );
  }
  return (
    <button type="button" className="link-btn" title={title} onClick={() => openEvidence(a)}>
      📎 {a.name}
    </button>
  );
}

export function Detail({ label, value }: { label: string; value?: ReactNode }) {
  return (
    <div className="detail">
      <dt>{label}</dt>
      <dd>{value === undefined || value === '' ? <span className="muted">—</span> : value}</dd>
    </div>
  );
}

export function downloadBlob(content: BlobPart, fileName: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

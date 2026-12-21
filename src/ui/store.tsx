import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { sampleData, SAMPLE_PROJECT_ID } from '../data/sample';
import type { AppData, Project } from '../domain/types';
import type { ValidationErrors } from '../domain/validation';
import type { OpResult } from '../store/operations';
import { loadData, parseData, saveData } from '../store/persistence';

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  text: string;
}

interface StoreValue {
  data: AppData;
  project: Project | undefined;
  projectId: string;
  setProjectId: (id: string) => void;
  /** Apply a validated operation; returns field errors on failure, or the new record id. */
  apply: (op: (d: AppData) => OpResult, successMessage?: string) => { errors?: ValidationErrors; id?: string };
  /** Apply an operation that cannot fail (deletes). */
  update: (fn: (d: AppData) => AppData, message?: string) => void;
  replaceAll: (d: AppData, message: string) => void;
  importJson: (json: string) => string | undefined;
  toasts: Toast[];
  notify: (text: string, kind?: Toast['kind']) => void;
  dismiss: (id: number) => void;
}

const StoreContext = createContext<StoreValue | null>(null);
const PROJECT_KEY = 'testpilot:currentProject';

function initialState(): { data: AppData; warning?: string } {
  const loaded = loadData();
  // First launch: seed the realistic sample project so the tool is explorable immediately.
  if (loaded.fresh) return { data: sampleData() };
  return { data: loaded.data, warning: loaded.error };
}

export function StoreProvider({ children, initialData }: { children: ReactNode; initialData?: AppData }) {
  const init = useRef(initialData ? { data: initialData } : initialState());
  const [data, setData] = useState<AppData>(init.current.data);
  const [projectId, setProjectIdState] = useState<string>(() => {
    let saved: string | null = null;
    try {
      saved = localStorage.getItem(PROJECT_KEY);
    } catch {
      /* storage unavailable (e.g. privacy mode) */
    }
    const ids = init.current.data.projects.map((p) => p.id);
    if (saved && ids.includes(saved)) return saved;
    return ids.includes(SAMPLE_PROJECT_ID) ? SAMPLE_PROJECT_ID : ids[0] ?? '';
  });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextToast = useRef(1);

  const notify = useCallback((text: string, kind: Toast['kind'] = 'success') => {
    const id = nextToast.current++;
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === 'error' ? 8000 : 3500);
  }, []);
  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  useEffect(() => {
    if (init.current.warning) notify(init.current.warning, 'error');
  }, [notify]);

  // Persist on every change; surface quota errors instead of failing silently.
  useEffect(() => {
    const err = saveData(data);
    if (err) notify(err, 'error');
  }, [data, notify]);

  // Keep the selected project valid when projects are added or removed.
  useEffect(() => {
    if (!data.projects.some((p) => p.id === projectId)) setProjectIdState(data.projects[0]?.id ?? '');
  }, [data.projects, projectId]);

  const setProjectId = useCallback((id: string) => {
    setProjectIdState(id);
    try {
      localStorage.setItem(PROJECT_KEY, id);
    } catch {
      /* ignore */
    }
  }, []);

  const dataRef = useRef(data);
  dataRef.current = data;

  const apply = useCallback<StoreValue['apply']>(
    (op, successMessage) => {
      const r = op(dataRef.current);
      if (!r.ok) return { errors: r.errors };
      dataRef.current = r.data;
      setData(r.data);
      if (successMessage) notify(successMessage);
      return { id: r.id };
    },
    [notify],
  );

  const update = useCallback<StoreValue['update']>(
    (fn, message) => {
      const next = fn(dataRef.current);
      dataRef.current = next;
      setData(next);
      if (message) notify(message);
    },
    [notify],
  );

  const replaceAll = useCallback(
    (d: AppData, message: string) => {
      dataRef.current = d;
      setData(d);
      setProjectIdState(d.projects[0]?.id ?? '');
      notify(message);
    },
    [notify],
  );

  const importJson = useCallback(
    (json: string) => {
      try {
        const d = parseData(json);
        replaceAll(d, `Imported ${d.projects.length} project(s)`);
        return undefined;
      } catch {
        return 'That file is not a valid TestPilot backup.';
      }
    },
    [replaceAll],
  );

  const value = useMemo<StoreValue>(
    () => ({
      data,
      project: data.projects.find((p) => p.id === projectId),
      projectId,
      setProjectId,
      apply,
      update,
      replaceAll,
      importJson,
      toasts,
      notify,
      dismiss,
    }),
    [data, projectId, setProjectId, apply, update, replaceAll, importJson, toasts, notify, dismiss],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(StoreContext);
  if (!v) throw new Error('useStore must be used inside StoreProvider');
  return v;
}


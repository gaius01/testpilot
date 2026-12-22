import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { sampleData, SAMPLE_PROJECT_ID } from '../data/sample';
import type { AppData, Attachment, Project } from '../domain/types';
import type { ValidationErrors } from '../domain/validation';
import type { OpResult } from '../store/operations';
import { loadData, parseData, saveData } from '../store/persistence';
import { diffActivity, type ActivityEntry } from '../domain/activity';
import { resultsEnvId, testedEnvironments } from '../domain/environments';
import { describeError, type RemoteBackend } from '../store/remote';
import { aiClient, type AiClient } from '../services/ai';

/** Who the data belongs to. Without an account the app runs purely in this browser. */
export type Account =
  | { kind: 'cloud'; email: string; backend: RemoteBackend; signOut: () => void }
  | { kind: 'demo'; exit: () => void };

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
  account?: Account;
  /** True while changes are still being sent to the server. */
  saving: boolean;
  /** Signed-in mode: upload evidence to storage. Undefined in browser-only mode. */
  uploadEvidence?: (file: File) => Promise<Attachment>;
  /** Signed-in mode: DeepSeek generation through the server, which keeps the key. */
  ai?: AiClient;
  /** Open an evidence file (data URL, or a signed link for stored files). */
  openEvidence: (a: Attachment) => void;
  /** An embeddable source for image evidence (data URL), or undefined if it can't be fetched. */
  evidenceImage: (a: Attachment) => Promise<string | undefined>;
  /**
   * Environment whose results the pages show. Defaults to where testing is now (or the
   * last tested one once released); earlier environments can be looked back at.
   */
  viewEnvId: string;
  setViewEnvId: (id: string) => void;
  /** True when looking back at an earlier environment: results there can't be added to. */
  viewingPast: boolean;
  /** Read-only activity log, newest first. For the next page pass the last entry's id as `beforeId`. */
  loadActivity: (q: ActivityQuery) => Promise<ActivityEntry[]>;
  /** Changes whenever new activity may have been logged, so open views can refresh. */
  activityVersion: number;
  toasts: Toast[];
  notify: (text: string, kind?: Toast['kind']) => void;
  dismiss: (id: number) => void;
}

const StoreContext = createContext<StoreValue | null>(null);
const PROJECT_KEY = 'testpilot:currentProject';
const ACTIVITY_KEY = 'testpilot:activity:v1';

export interface ActivityQuery { projectId?: string; recordId?: string; beforeId?: string; limit?: number }

function loadLocalActivity(): ActivityEntry[] {
  try {
    const raw = localStorage.getItem(ACTIVITY_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

/** Newest first, filtered and paged the same way as the server query. */
export function queryActivity(list: ActivityEntry[], q: ActivityQuery): ActivityEntry[] {
  return list
    .filter((e) => (!q.projectId || e.projectId === q.projectId) && (!q.recordId || e.recordId === q.recordId) && (!q.beforeId || Number(e.id) < Number(q.beforeId)))
    // Ids only ever increase, so they order entries even when several share a timestamp.
    .sort((a, b) => Number(b.id) - Number(a.id))
    .slice(0, q.limit ?? 100);
}

function initialState(): { data: AppData; warning?: string } {
  const loaded = loadData();
  // First launch: seed the realistic sample project so the tool is explorable immediately.
  if (loaded.fresh) return { data: sampleData() };
  return { data: loaded.data, warning: loaded.error };
}

export function StoreProvider({ children, initialData, account, ai: aiOverride }: { children: ReactNode; initialData?: AppData; account?: Account; ai?: AiClient }) {
  const cloud = account?.kind === 'cloud' ? account : undefined;
  const ai = useMemo(() => aiOverride ?? (cloud ? aiClient(cloud.backend) : undefined), [aiOverride, cloud]);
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

  const dataRef = useRef(data);
  dataRef.current = data;

  // Browser-only/demo mode: the activity log lives in this browser, append-only.
  const localActivity = useRef<ActivityEntry[] | null>(null);
  const logged = useRef<AppData>(init.current.data);
  const [activityVersion, setActivityVersion] = useState(0);

  // Signed-in mode: the last state the server confirmed, and a queue so saves run in order.
  const synced = useRef<AppData>(init.current.data);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [pending, setPending] = useState(0);

  // Persist on every change; surface errors instead of failing silently.
  useEffect(() => {
    if (!cloud) {
      const err = saveData(data);
      if (err) notify(err, 'error');
      if (data !== logged.current) {
        localActivity.current ??= loadLocalActivity();
        const seq = localActivity.current.length;
        const added = diffActivity(logged.current, data, account?.kind === 'demo' ? 'Demo user' : 'This browser', new Date().toISOString(), (() => { let n = seq; return () => String(++n); })());
        logged.current = data;
        if (added.length) {
          localActivity.current = [...localActivity.current, ...added];
          try {
            localStorage.setItem(ACTIVITY_KEY, JSON.stringify(localActivity.current));
          } catch {
            /* storage full: the log still holds this session */
          }
          setActivityVersion((v) => v + 1);
        }
      }
      return;
    }
    if (data === synced.current) return;
    setPending((n) => n + 1);
    queue.current = queue.current.then(async () => {
      // Send whatever is current when this turn comes, so rapid edits are batched.
      const target = dataRef.current;
      try {
        await cloud.backend.push(synced.current, target);
        synced.current = target;
        setActivityVersion((v) => v + 1);
      } catch (e) {
        notify(`Could not save to the server: ${describeError(e)}. Your latest saved data has been reloaded.`, 'error');
        try {
          const fresh = await cloud.backend.load();
          synced.current = fresh;
          dataRef.current = fresh;
          setData(fresh);
        } catch {
          notify('Could not reach the server. Check your connection and reload the page.', 'error');
        }
      } finally {
        setPending((n) => n - 1);
      }
    });
  }, [data, notify, cloud]);

  // Warn before closing the tab while changes are still being saved.
  useEffect(() => {
    if (!pending) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [pending]);

  const openEvidence = useCallback(
    (a: Attachment) => {
      if (a.dataUrl) {
        window.open(a.dataUrl, '_blank', 'noopener');
        return;
      }
      if (!cloud) return notify('This file is only available when signed in.', 'error');
      // Open the tab now (inside the click) so pop-up blockers allow it, then point it at the file.
      const tab = window.open('', '_blank');
      cloud.backend.evidenceUrl(a).then(
        (url) => (tab ? (tab.location.href = url) : window.location.assign(url)),
        (e) => {
          tab?.close();
          notify(`Could not open "${a.name}": ${describeError(e)}`, 'error');
        },
      );
    },
    [cloud, notify],
  );

  const evidenceImage = useCallback(
    async (a: Attachment): Promise<string | undefined> => {
      if (!a.type.startsWith('image/')) return undefined;
      if (a.dataUrl) return a.dataUrl;
      if (!cloud) return undefined;
      try {
        // Inline the image so a downloaded report still shows it after the signed link expires.
        const blob = await (await fetch(await cloud.backend.evidenceUrl(a))).blob();
        return await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(r.error);
          r.readAsDataURL(blob);
        });
      } catch {
        return undefined;
      }
    },
    [cloud],
  );

  // The chosen environment is kept per project and per stage: after a move, the new one shows.
  const [viewChoice, setViewChoice] = useState<{ key: string; envId: string } | null>(null);
  const currentProject = data.projects.find((p) => p.id === projectId);
  const viewKey = currentProject ? `${currentProject.id}:${currentProject.currentEnvId}` : '';
  const defaultEnv = currentProject ? resultsEnvId(currentProject) : '';
  const viewEnvId =
    viewChoice?.key === viewKey && currentProject && testedEnvironments(currentProject).some((e) => e.id === viewChoice.envId)
      ? viewChoice.envId
      : defaultEnv;
  const setViewEnvId = useCallback((envId: string) => setViewChoice({ key: viewKey, envId }), [viewKey]);
  const viewingPast = viewEnvId !== defaultEnv;

  const loadActivity = useCallback(
    async (q: ActivityQuery) => {
      if (cloud) return cloud.backend.activity(q);
      localActivity.current ??= loadLocalActivity();
      return queryActivity(localActivity.current, q);
    },
    [cloud],
  );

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
      account,
      saving: pending > 0,
      uploadEvidence: cloud ? (f: File) => cloud.backend.uploadEvidence(f) : undefined,
      ai,
      openEvidence,
      evidenceImage,
      viewEnvId,
      setViewEnvId,
      viewingPast,
      loadActivity,
      activityVersion,
      toasts,
      notify,
      dismiss,
    }),
    [data, projectId, setProjectId, apply, update, replaceAll, importJson, account, pending, cloud, ai, openEvidence, evidenceImage, viewEnvId, setViewEnvId, viewingPast, loadActivity, activityVersion, toasts, notify, dismiss],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(StoreContext);
  if (!v) throw new Error('useStore must be used inside StoreProvider');
  return v;
}


'use client';
/**
 * Unposted recordings, kept in this browser (IndexedDB) so a take is never lost: closing the tab
 * mid-recording or during review, a crash, or a dropped connection. /record offers it back as
 * "Finish your pod". One draft at a time; it belongs to the account that recorded it, is cleared
 * when it's posted or thrown away, on logging out, and after DRAFT_MAX_AGE_MS.
 *
 * The recorder hands over one-second chunks as they arrive, so even a take cut off mid-way keeps
 * all but its last second. Nothing here leaves the device; every failure (private mode, storage
 * blocked or full) is silent and only means there's no draft.
 */
import { MIN_BLURB_MS } from '@poddn/core';
import { rememberMode } from './resume';

export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export interface DraftMeta {
  /** The take's id, which is also the pod's id when it's posted. */
  id: string;
  /** The account that recorded it: offered back only to them. */
  uid: string;
  mime: string;
  durationMs: number;
  /** 'recording': cut off mid-take; 'take': stopped and waiting to be posted. */
  status: 'recording' | 'take';
  savedAt: number;
  caption?: string;
  topic?: string | null;
  tags?: string[];
}

export interface Draft { meta: DraftMeta; blob: Blob }

/** Whether a saved draft should be offered back to `uid` now. Pure, so it's unit-tested. */
export function draftUsable(meta: DraftMeta | null | undefined, uid: string | null, now = Date.now()): boolean {
  return !!meta && !!uid && meta.uid === uid && meta.durationMs >= MIN_BLURB_MS && now - meta.savedAt <= DRAFT_MAX_AGE_MS;
}

const DB_NAME = 'poddn-drafts';
const META = 'meta';
const CHUNKS = 'chunks';
const KEY = 'current';

let dbp: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        req.result.createObjectStore(META);
        req.result.createObjectStore(CHUNKS);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    dbp.catch(() => { dbp = null; });
  }
  return dbp;
}

function tx<T>(mode: IDBTransactionMode, run: (meta: IDBObjectStore, chunks: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  return db().then((d) => new Promise<T | undefined>((resolve, reject) => {
    const t = d.transaction([META, CHUNKS], mode);
    const req = run(t.objectStore(META), t.objectStore(CHUNKS));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

/** Writes happen one after another, in the order they were asked for. */
let queue: Promise<unknown> = Promise.resolve();
function enqueue<T>(fn: () => Promise<T>): Promise<T | undefined> {
  const next = queue.then(fn, fn).catch(() => undefined);
  queue = next;
  return next;
}

/** Chunk keys sort by take, then order: "<id>:000042". */
const chunkKey = (id: string, seq: number) => `${id}:${String(seq).padStart(6, '0')}`;
const chunkRange = (id: string) => IDBKeyRange.bound(`${id}:`, `${id}:￿`);

/** A new take has started: it replaces any older draft. */
export function beginDraft(meta: Pick<DraftMeta, 'id' | 'uid' | 'mime'>) {
  return enqueue(() => tx('readwrite', (m, c) => {
    c.clear();
    m.put({ ...meta, durationMs: 0, status: 'recording', savedAt: Date.now() } satisfies DraftMeta, KEY);
  }));
}

/** Another second of audio: stored with how long the take is so far. */
export function appendDraftChunk(id: string, seq: number, chunk: Blob, durationMs: number) {
  return enqueue(() => tx('readwrite', (m, c) => {
    c.put(chunk, chunkKey(id, seq));
    const get = m.get(KEY);
    get.onsuccess = () => {
      const cur = get.result as DraftMeta | undefined;
      if (cur?.id === id) m.put({ ...cur, durationMs, savedAt: Date.now() }, KEY);
    };
  })).then(() => {
    // A take worth keeping makes recording what you were last doing ("/" brings you back to it).
    if (durationMs >= MIN_BLURB_MS) rememberMode('record');
  });
}

/** Changes to the take's details: stopped with its final length, or a caption, category or tags. */
export function updateDraft(id: string, patch: Partial<Omit<DraftMeta, 'id' | 'uid'>>) {
  return enqueue(() => tx('readwrite', (m) => {
    const get = m.get(KEY);
    get.onsuccess = () => {
      const cur = get.result as DraftMeta | undefined;
      if (cur?.id === id) m.put({ ...cur, ...patch, savedAt: Date.now() }, KEY);
    };
  }));
}

/** The saved take for `uid`, put back together, or null. An unusable one is thrown away. */
export async function loadDraft(uid: string | null): Promise<Draft | null> {
  try {
    await queue;
    const meta = (await tx<DraftMeta>('readonly', (m) => m.get(KEY))) ?? null;
    if (!meta) return null;
    if (!draftUsable(meta, uid)) {
      // Too short, too old, or nothing in it: gone. Another account's: left for them.
      if (meta.uid === uid || Date.now() - meta.savedAt > DRAFT_MAX_AGE_MS) void clearDraft();
      return null;
    }
    const chunks = (await tx<Blob[]>('readonly', (_m, c) => c.getAll(chunkRange(meta.id)))) ?? [];
    if (!chunks.length) { void clearDraft(); return null; }
    return { meta, blob: new Blob(chunks, { type: meta.mime }) };
  } catch {
    return null;
  }
}

export function clearDraft() {
  return enqueue(() => tx('readwrite', (m, c) => { m.clear(); c.clear(); }));
}

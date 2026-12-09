import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { TranscriptSegment } from '@poddn/core';

export type Db = SupabaseClient;

export function createServiceClient(url: string, serviceRoleKey: string): Db {
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { 'x-client-info': 'poddn-worker' } },
  });
}

export interface JobRow {
  id: number;
  type: string;
  blurb_id: string | null;
  payload: Record<string, unknown>;
  status: 'queued' | 'running' | 'done' | 'failed';
  attempts: number;
  max_attempts: number;
}

export type BlurbStatus = 'processing' | 'held' | 'ready' | 'failed' | 'removed';
export type AudioBucket = 'audio' | 'quarantine';

export interface BlurbRow {
  id: string;
  author_id: string;
  raw_path: string | null;
  audio_path: string | null;
  audio_bucket: AudioBucket;
  title: string | null;
  caption: string | null;
  /** Category: venting | tips | wins | questions. */
  topic: string | null;
  tags: string[];
  status: BlurbStatus;
  duration_ms: number;
  is_anonymous: boolean;
  /** Transcript checkpoint (B10): set as soon as transcription succeeds, so retries reuse it. */
  transcript: string | null;
  transcript_segments: TranscriptSegment[] | null;
  language: string | null;
}

export interface CommentRow {
  id: string;
  body: string;
  author_id: string;
  hidden_at: string | null;
}

export interface ProfileTextRow {
  id: string;
  handle: string;
  display_name: string;
  bio: string | null;
  avatar_url: string | null;
}

/** "Find me elsewhere" on a profile: canonical https URLs (the database checks them). */
export interface ProfileLinksRow {
  website: string | null;
  socials: Record<string, unknown> | null;
}

/** Author-editable fields of a processing blurb (update_blurb), as last read. */
export interface ProcessingSnapshot {
  title: string | null;
  caption: string | null;
  topic: string | null;
}

const BLURB_COLUMNS =
  'id, author_id, raw_path, audio_path, audio_bucket, title, caption, topic, tags, status, duration_ms, is_anonymous, transcript, transcript_segments, language';

/** Storage + row access the job handlers need (thin layer so tests can fake it). */
export interface BlurbStore {
  getBlurb(id: string): Promise<BlurbRow | null>;
  updateBlurb(id: string, patch: Record<string, unknown>): Promise<void>;
  /**
   * The final write of processing: applies `patch` only while the blurb is still processing and
   * its author-editable fields still match `expected` (what was screened). Returns false (and
   * writes nothing) if the author deleted it, a moderator removed it or it changed meanwhile.
   */
  finishProcessing(id: string, patch: Record<string, unknown>, expected: ProcessingSnapshot): Promise<boolean>;
  getComment(id: string): Promise<CommentRow | null>;
  hideComment(id: string, reason: string): Promise<void>;
  getProfile(id: string): Promise<ProfileTextRow | null>;
  getProfileLinks(id: string): Promise<ProfileLinksRow | null>;
  updateProfile(id: string, patch: Record<string, unknown>): Promise<void>;
  download(bucket: string, path: string): Promise<Buffer>;
  upload(bucket: string, path: string, data: Buffer, contentType: string): Promise<void>;
  /** Copy then delete (works across buckets). */
  move(fromBucket: string, toBucket: string, path: string, contentType: string): Promise<void>;
  publicUrl(bucket: string, path: string): string;
  remove(bucket: string, paths: string[]): Promise<void>;
  /** Full paths of the objects directly inside `prefix` (a folder, no trailing slash). */
  list(bucket: string, prefix: string): Promise<string[]>;
  rpc<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>;
}

/** Cache audio for a day: removals rely on the object disappearing from the CDN reasonably fast. */
export const AUDIO_CACHE_SECONDS = '86400';

export function createBlurbStore(db: Db): BlurbStore {
  const store: BlurbStore = {
    async getBlurb(id) {
      const { data, error } = await db.from('blurbs').select(BLURB_COLUMNS).eq('id', id).maybeSingle();
      if (error) throw new Error(`load blurb ${id}: ${error.message}`);
      return (data as BlurbRow | null) ?? null;
    },
    async updateBlurb(id, patch) {
      const { error } = await db.from('blurbs').update(patch).eq('id', id);
      if (error) throw new Error(`update blurb ${id}: ${error.message}`);
    },
    async finishProcessing(id, patch, expected) {
      let q = db.from('blurbs').update(patch).eq('id', id).eq('status', 'processing');
      for (const [column, value] of Object.entries(expected)) q = value === null ? q.is(column, null) : q.eq(column, value);
      const { data, error } = await q.select('id');
      if (error) throw new Error(`finish blurb ${id}: ${error.message}`);
      return Array.isArray(data) && data.length > 0;
    },
    async getComment(id) {
      const { data, error } = await db.from('comments').select('id, body, author_id, hidden_at').eq('id', id).maybeSingle();
      if (error) throw new Error(`load comment ${id}: ${error.message}`);
      return (data as CommentRow | null) ?? null;
    },
    async hideComment(id, reason) {
      const { error } = await db
        .from('comments')
        .update({ hidden_at: new Date().toISOString(), hidden_reason: reason.slice(0, 200) })
        .eq('id', id);
      if (error) throw new Error(`hide comment ${id}: ${error.message}`);
    },
    async getProfile(id) {
      const { data, error } = await db.from('profiles').select('id, handle, display_name, bio, avatar_url').eq('id', id).maybeSingle();
      if (error) throw new Error(`load profile ${id}: ${error.message}`);
      return (data as ProfileTextRow | null) ?? null;
    },
    async getProfileLinks(id) {
      const { data, error } = await db.from('profiles').select('website, socials').eq('id', id).maybeSingle();
      if (error) throw new Error(`load profile links ${id}: ${error.message}`);
      return (data as ProfileLinksRow | null) ?? null;
    },
    async updateProfile(id, patch) {
      const { error } = await db.from('profiles').update(patch).eq('id', id);
      if (error) throw new Error(`update profile ${id}: ${error.message}`);
    },
    async download(bucket, path) {
      const { data, error } = await db.storage.from(bucket).download(path);
      if (error || !data) throw new Error(`download ${bucket}/${path}: ${error?.message ?? 'no data'}`);
      return Buffer.from(await data.arrayBuffer());
    },
    async upload(bucket, path, data, contentType) {
      const { error } = await db.storage.from(bucket).upload(path, data, {
        contentType,
        upsert: true,
        cacheControl: AUDIO_CACHE_SECONDS,
      });
      if (error) throw new Error(`upload ${bucket}/${path}: ${error.message}`);
    },
    async move(fromBucket, toBucket, path, contentType) {
      const data = await store.download(fromBucket, path);
      await store.upload(toBucket, path, data, contentType);
      await store.remove(fromBucket, [path]);
    },
    publicUrl(bucket, path) {
      return db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    },
    async remove(bucket, paths) {
      if (!paths.length) return;
      const { error } = await db.storage.from(bucket).remove(paths);
      if (error) throw new Error(`remove ${bucket}/${paths.join(',')}: ${error.message}`);
    },
    async list(bucket, prefix) {
      const { data, error } = await db.storage.from(bucket).list(prefix, { limit: 1000 });
      if (error) throw new Error(`list ${bucket}/${prefix}: ${error.message}`);
      // Folders come back as entries without an id; only files are returned.
      return (data ?? []).filter((o) => o.id).map((o) => `${prefix}/${o.name}`);
    },
    async rpc<T>(name: string, args: Record<string, unknown> = {}) {
      const { data, error } = await db.rpc(name, args);
      if (error) throw new Error(`${name}: ${error.message}`);
      return data as T;
    },
  };
  return store;
}

/** The Postgres job queue (claim_job / complete_job / fail_job RPCs). */
export interface JobQueue {
  claim(workerId: string, types: string[]): Promise<JobRow | null>;
  /** `workerId`: only the worker holding the job can finish it (a re-claimed job isn't ours). */
  complete(id: number, workerId?: string): Promise<void>;
  fail(id: number, error: string, workerId?: string): Promise<void>;
}

export function createJobQueue(db: Db): JobQueue {
  return {
    async claim(workerId, types) {
      const { data, error } = await db.rpc('claim_job', { p_worker: workerId, p_types: types });
      if (error) throw new Error(`claim_job: ${error.message}`);
      const rows = (Array.isArray(data) ? data : data ? [data] : []) as JobRow[];
      return rows[0] ?? null;
    },
    async complete(id, workerId) {
      const { error } = await db.rpc('complete_job', { p_id: id, ...(workerId ? { p_worker: workerId } : {}) });
      if (error) throw new Error(`complete_job ${id}: ${error.message}`);
    },
    async fail(id, message, workerId) {
      const { error } = await db.rpc('fail_job', { p_id: id, p_error: message.slice(0, 2000), ...(workerId ? { p_worker: workerId } : {}) });
      if (error) throw new Error(`fail_job ${id}: ${error.message}`);
    },
  };
}

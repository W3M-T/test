import { createClient, type SupabaseClient } from '@supabase/supabase-js';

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

export interface BlurbRow {
  id: string;
  author_id: string;
  raw_path: string | null;
  audio_path: string | null;
  title: string | null;
  caption: string | null;
  topic: string | null;
  status: 'processing' | 'ready' | 'failed' | 'removed';
  duration_ms: number;
}

/** Storage + row access the job handlers need (thin layer so tests can fake it). */
export interface BlurbStore {
  getBlurb(id: string): Promise<BlurbRow | null>;
  updateBlurb(id: string, patch: Record<string, unknown>): Promise<void>;
  download(bucket: string, path: string): Promise<Buffer>;
  upload(bucket: string, path: string, data: Buffer, contentType: string): Promise<void>;
  publicUrl(bucket: string, path: string): string;
  remove(bucket: string, paths: string[]): Promise<void>;
}

export function createBlurbStore(db: Db): BlurbStore {
  return {
    async getBlurb(id) {
      const { data, error } = await db
        .from('blurbs')
        .select('id, author_id, raw_path, audio_path, title, caption, topic, status, duration_ms')
        .eq('id', id)
        .maybeSingle();
      if (error) throw new Error(`load blurb ${id}: ${error.message}`);
      return (data as BlurbRow | null) ?? null;
    },
    async updateBlurb(id, patch) {
      const { error } = await db.from('blurbs').update(patch).eq('id', id);
      if (error) throw new Error(`update blurb ${id}: ${error.message}`);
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
        cacheControl: '31536000',
      });
      if (error) throw new Error(`upload ${bucket}/${path}: ${error.message}`);
    },
    publicUrl(bucket, path) {
      return db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
    },
    async remove(bucket, paths) {
      if (!paths.length) return;
      const { error } = await db.storage.from(bucket).remove(paths);
      if (error) throw new Error(`remove ${bucket}/${paths.join(',')}: ${error.message}`);
    },
  };
}

/** The Postgres job queue (claim_job / complete_job / fail_job RPCs). */
export interface JobQueue {
  claim(workerId: string, types: string[]): Promise<JobRow | null>;
  complete(id: number): Promise<void>;
  fail(id: number, error: string): Promise<void>;
}

export function createJobQueue(db: Db): JobQueue {
  return {
    async claim(workerId, types) {
      const { data, error } = await db.rpc('claim_job', { p_worker: workerId, p_types: types });
      if (error) throw new Error(`claim_job: ${error.message}`);
      const rows = (Array.isArray(data) ? data : data ? [data] : []) as JobRow[];
      return rows[0] ?? null;
    },
    async complete(id) {
      const { error } = await db.rpc('complete_job', { p_id: id });
      if (error) throw new Error(`complete_job ${id}: ${error.message}`);
    },
    async fail(id, message) {
      const { error } = await db.rpc('fail_job', { p_id: id, p_error: message.slice(0, 2000) });
      if (error) throw new Error(`fail_job ${id}: ${error.message}`);
    },
  };
}

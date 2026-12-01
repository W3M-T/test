import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { run } from '../src/audio/ffmpeg';
import type { Db } from '../src/supabase';

export const tempDir = () => mkdtemp(join(tmpdir(), 'poddn-test-'));

/**
 * A speech-like test signal: `lead` s of silence, `body` s of a tremolo tone at
 * `volume` dB, `tail` s of silence. Stereo 48 kHz WAV, like a phone might send.
 */
export async function makeClip(path: string, opts: { lead?: number; body?: number; tail?: number; volumeDb?: number } = {}) {
  const { lead = 1, body = 4, tail = 1, volumeDb = -8 } = opts;
  await run('ffmpeg', [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${lead}`,
    '-f', 'lavfi', '-i', `sine=f=220:r=48000:d=${body}`,
    '-f', 'lavfi', '-i', `anullsrc=r=48000:cl=stereo:d=${tail}`,
    '-filter_complex', `[1]tremolo=f=3:d=0.7,volume=${volumeDb}dB,aformat=channel_layouts=stereo[t];[0][t][2]concat=n=3:v=0:a=1`,
    path,
  ]);
}

type Row = Record<string, unknown>;

/** Just enough of the supabase-js surface for the worker's adapters. */
export function fakeSupabase(init: { blurbs?: Row[]; files?: Record<string, Buffer>; jobs?: Row[] } = {}) {
  const blurbs = new Map<string, Row>((init.blurbs ?? []).map((b) => [b.id as string, { ...b }]));
  const files = new Map<string, Buffer>(Object.entries(init.files ?? {}));
  const jobs = [...(init.jobs ?? [])];
  const rpcCalls: { name: string; args: Row }[] = [];
  const failures: { download?: boolean } = {};

  const db = {
    from(table: string) {
      if (table !== 'blurbs') throw new Error(`fake: unexpected table ${table}`);
      return {
        select: () => ({
          eq: (_c: string, id: string) => ({
            maybeSingle: async () => ({ data: blurbs.get(id) ?? null, error: null }),
          }),
        }),
        update: (patch: Row) => ({
          eq: async (_c: string, id: string) => {
            const row = blurbs.get(id);
            if (!row) return { error: { message: 'not found' } };
            blurbs.set(id, { ...row, ...patch });
            return { error: null };
          },
        }),
      };
    },
    storage: {
      from(bucket: string) {
        return {
          download: async (path: string) => {
            const buf = files.get(`${bucket}/${path}`);
            if (failures.download) return { data: null, error: { message: 'storage unavailable' } };
            return buf ? { data: new Blob([new Uint8Array(buf)]), error: null } : { data: null, error: { message: 'Object not found' } };
          },
          upload: async (path: string, data: Buffer) => {
            files.set(`${bucket}/${path}`, Buffer.from(data));
            return { error: null };
          },
          getPublicUrl: (path: string) => ({ data: { publicUrl: `https://cdn.test/storage/v1/object/public/${bucket}/${path}` } }),
          remove: async (paths: string[]) => {
            for (const p of paths) files.delete(`${bucket}/${p}`);
            return { error: null };
          },
        };
      },
    },
    async rpc(name: string, args: Row) {
      rpcCalls.push({ name, args });
      if (name === 'claim_job') {
        const job = jobs.shift();
        return { data: job ? [{ ...job, status: 'running', attempts: ((job.attempts as number) ?? 0) + 1 }] : [], error: null };
      }
      return { data: null, error: null };
    },
  };
  return { db: db as unknown as Db, blurbs, files, rpcCalls, failures };
}

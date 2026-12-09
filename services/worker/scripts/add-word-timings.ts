/**
 * Adds word-level caption timings to pods transcribed before they were kept (big captions follow
 * the voice word by word; without them, word times are estimated on the device).
 *
 * Dry run (the default): counts the pods and the cost, changes nothing, calls no AI:
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run words:backfill -w @poddn/worker
 *
 * For real (transcribes each pod's audio again with whisper-1, about $0.006 a minute):
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... OPENAI_API_KEY=... \
 *     npm run words:backfill -w @poddn/worker -- --write [--limit 50] [--id <pod id> ...]
 *
 * Idempotent: pods that already have word timings are skipped, so it can be stopped and run again.
 * Transcript text and segment times are never changed, only `words` added inside each segment.
 */
import { createClient } from '@supabase/supabase-js';
import OpenAI from 'openai';
import type { TranscriptSegment } from '@poddn/core';
import { PRICES } from '../src/ai/budget';
import { createOpenAITranscriber } from '../src/ai/transcribe';
import { addWordTimings, type WordTimingPod, type WordTimingStore } from '../src/ai/wordTimings';

const args = process.argv.slice(2);
const write = args.includes('--write');
const flag = (name: string) => args.flatMap((a, i) => (a === name && args[i + 1] ? [args[i + 1]!] : []));
const limitArg = flag('--limit')[0];
const limit = limitArg ? Number.parseInt(limitArg, 10) : undefined;
const ids = flag('--id');
if (limitArg && (!Number.isFinite(limit) || limit! < 1)) {
  console.error('--limit must be a whole number above 0');
  process.exit(2);
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
if (write && !process.env.OPENAI_API_KEY) {
  console.error('--write needs OPENAI_API_KEY (whisper-1 gives the word timings)');
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

const store: WordTimingStore = {
  async page(afterId, pageSize) {
    let q = db.from('blurbs')
      .select('id, duration_ms, audio_bucket, audio_path, transcript, transcript_segments')
      .eq('status', 'ready').not('audio_path', 'is', null).not('transcript', 'is', null)
      .order('id', { ascending: true }).limit(pageSize);
    if (afterId) q = q.gt('id', afterId);
    const { data, error } = await q;
    if (error) throw new Error(`list pods: ${error.message}`);
    return (data ?? []) as WordTimingPod[];
  },
  async download(bucket, path) {
    const { data, error } = await db.storage.from(bucket).download(path);
    if (error || !data) throw new Error(`download ${bucket}/${path}: ${error?.message ?? 'no data'}`);
    return Buffer.from(await data.arrayBuffer());
  },
  async saveSegments(id, transcript, segments: TranscriptSegment[]) {
    const { data, error } = await db.from('blurbs').update({ transcript_segments: segments })
      .eq('id', id).eq('status', 'ready').eq('transcript', transcript).select('id');
    if (error) throw new Error(`save ${id}: ${error.message}`);
    return Array.isArray(data) && data.length > 0;
  },
};

const transcriber = write ? createOpenAITranscriber(new OpenAI({ apiKey: process.env.OPENAI_API_KEY }), 'whisper-1') : null;
console.log(write ? `Adding word timings on ${new URL(url).host}…` : `Dry run on ${new URL(url).host} (nothing is changed; add --write to do it)`);
const r = await addWordTimings(store, transcriber, { write, limit, ids, log: (l) => console.log(l) });
const cost = (r.minutes * PRICES.whisperPerMinute).toFixed(2);
console.log(
  write
    ? `Done: ${r.done} pods timed, ${r.already} already had timings, ${r.empty} with nothing to time, ${r.mismatched} left (text didn't match), ${r.changed} changed meanwhile, ${r.failed} failed. About $${cost} of transcription.`
    : `${r.wouldDo} pods need word timings (${r.minutes.toFixed(1)} minutes of audio, about $${cost}); ${r.already} already have them; ${r.empty} have nothing to time.`,
);
if (r.failed > 0) process.exitCode = 1;

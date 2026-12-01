import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Enricher } from '../src/ai/enrich';
import type { Moderator } from '../src/ai/moderate';
import type { Transcriber } from '../src/ai/transcribe';
import { deleteAudioJob } from '../src/jobs/deleteAudio';
import { processAudioJob } from '../src/jobs/processAudio';
import { JobRunner } from '../src/jobs/runner';
import { createBlurbStore, createJobQueue, type JobRow } from '../src/supabase';
import { fakeSupabase, makeClip, tempDir } from './helpers';

const BLURB = '10000000-0000-0000-0000-000000000001';
const AUTHOR = '00000000-0000-0000-0000-00000000000a';
const RAW = `${AUTHOR}/${BLURB}.m4a`;

async function clip(): Promise<Buffer> {
  const dir = await tempDir();
  const p = join(dir, 'in.wav');
  await makeClip(p, { lead: 0.5, body: 4, tail: 0.5 });
  return readFile(p);
}

const transcriber: Transcriber = {
  async transcribe(_path, durationMs) {
    return { text: 'Your first business should be boring. Lawn care works.', language: 'en', model: 'fake',
      segments: [{ start: 0, end: durationMs, text: 'Your first business should be boring. Lawn care works.' }] };
  },
};
const cleanModerator: Moderator = { async moderate() { return { model: 'fake', flagged: false, remove: false, categories: [], top_scores: {} }; } };
const removingModerator: Moderator = {
  async moderate() { return { model: 'fake', flagged: true, remove: true, categories: ['harassment/threatening'], top_scores: { 'harassment/threatening': 0.97 } }; },
};
const enricher: Enricher = { async enrich() { return { title: 'Start boring', topic: 'business', source: 'claude' }; } };
const job = (over: Partial<JobRow> = {}): JobRow => ({
  id: 1, type: 'process_audio', blurb_id: BLURB, payload: {}, status: 'running', attempts: 1, max_attempts: 3, ...over,
});
const baseBlurb = { id: BLURB, author_id: AUTHOR, raw_path: RAW, audio_path: null, title: null, caption: null, topic: 'money', status: 'processing', duration_ms: 5000 };

describe('process_audio job', () => {
  it('publishes a processed blurb and cleans up the raw upload', async () => {
    const fake = fakeSupabase({ blurbs: [baseBlurb], files: { [`uploads/${RAW}`]: await clip() } });
    const outcome = await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: cleanModerator, enricher });
    expect(outcome).toBe('ready');
    const row = fake.blurbs.get(BLURB)!;
    expect(row).toMatchObject({
      status: 'ready',
      audio_path: `blurbs/${BLURB}.m4a`,
      audio_url: `https://cdn.test/storage/v1/object/public/audio/blurbs/${BLURB}.m4a`,
      transcript: 'Your first business should be boring. Lawn care works.',
      title: 'Start boring', // filled because the author left it blank
      topic: 'money', // the author's choice wins over the suggestion
      language: 'en',
    });
    expect(row.duration_ms as number).toBeGreaterThan(3800);
    expect((row.waveform as number[]).length).toBe(64);
    expect(fake.files.has(`audio/blurbs/${BLURB}.m4a`)).toBe(true);
    expect(fake.files.has(`uploads/${RAW}`)).toBe(false);
  }, 60_000);

  it('removes blurbs that fail moderation', async () => {
    const fake = fakeSupabase({ blurbs: [baseBlurb], files: { [`uploads/${RAW}`]: await clip() } });
    const outcome = await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: removingModerator, enricher });
    expect(outcome).toBe('removed');
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'removed', removed_reason: 'moderation' });
    expect((fake.blurbs.get(BLURB)!.moderation as { categories: string[] }).categories).toEqual(['harassment/threatening']);
  }, 60_000);

  it('still publishes when transcription is down', async () => {
    const fake = fakeSupabase({ blurbs: [baseBlurb], files: { [`uploads/${RAW}`]: await clip() } });
    const broken: Transcriber = { async transcribe() { throw new Error('503'); } };
    const outcome = await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber: broken, moderator: cleanModerator, enricher });
    expect(outcome).toBe('ready');
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'ready', transcript: null, transcript_segments: [] });
  }, 60_000);

  it('marks unreadable uploads failed without retrying', async () => {
    const fake = fakeSupabase({ blurbs: [baseBlurb], files: { [`uploads/${RAW}`]: Buffer.from('not audio at all') } });
    const outcome = await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: cleanModerator, enricher });
    expect(outcome).toBe('failed');
    expect(fake.blurbs.get(BLURB)!.status).toBe('failed');
    expect(String(fake.blurbs.get(BLURB)!.processing_error)).toMatch(/Could not read the recording/);
  });

  it('skips blurbs that are no longer processing', async () => {
    const fake = fakeSupabase({ blurbs: [{ ...baseBlurb, status: 'removed' }] });
    expect(await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: cleanModerator, enricher })).toBe('skipped');
  });
});

describe('job runner', () => {
  it('completes successful jobs and fail_job()s transient errors for retry', async () => {
    const fake = fakeSupabase({
      blurbs: [baseBlurb],
      files: { [`uploads/${RAW}`]: await clip() },
      jobs: [{ id: 7, type: 'process_audio', blurb_id: BLURB, payload: {}, attempts: 0, max_attempts: 3 }],
    });
    fake.failures.download = true; // storage outage → transient
    const store = createBlurbStore(fake.db);
    const runner = new JobRunner({
      queue: createJobQueue(fake.db), workerId: 'test', concurrency: 1, pollIntervalMs: 10,
      handlers: { process_audio: (j) => processAudioJob(j, { store, transcriber, moderator: cleanModerator, enricher }) },
    });
    expect(await runner.tick()).toBe(true);
    const fail = fake.rpcCalls.find((c) => c.name === 'fail_job');
    expect(fail?.args).toMatchObject({ p_id: 7 });
    expect(String(fail?.args.p_error)).toMatch(/storage unavailable/);
    expect(fake.blurbs.get(BLURB)!.status).toBe('processing'); // left for the retry
    expect(fake.rpcCalls.find((c) => c.name === 'claim_job')?.args).toEqual({ p_worker: 'test', p_types: ['process_audio'] });

    // Retry succeeds once storage is back.
    fake.failures.download = false;
    (fake as unknown as { db: { rpc: Function } }).db.rpc = (async (name: string, args: Record<string, unknown>) => {
      fake.rpcCalls.push({ name, args });
      if (name === 'claim_job') return { data: [{ id: 7, type: 'process_audio', blurb_id: BLURB, payload: {}, status: 'running', attempts: 2, max_attempts: 3 }], error: null };
      return { data: null, error: null };
    }) as never;
    expect(await runner.tick()).toBe(true);
    expect(fake.rpcCalls.filter((c) => c.name === 'complete_job')).toHaveLength(1);
    expect(fake.blurbs.get(BLURB)!.status).toBe('ready');
    expect(runner.status).toMatchObject({ processed: 1, failed: 1, in_flight: 0 });
  }, 60_000);

  it('reports an empty queue and fails unknown job types', async () => {
    const fake = fakeSupabase({ jobs: [{ id: 9, type: 'mystery', blurb_id: null, payload: {}, attempts: 0, max_attempts: 3 }] });
    const runner = new JobRunner({ queue: createJobQueue(fake.db), workerId: 'w', concurrency: 1, pollIntervalMs: 10, handlers: { mystery2: async () => {} } });
    expect(await runner.tick()).toBe(true);
    expect(fake.rpcCalls.find((c) => c.name === 'fail_job')?.args).toMatchObject({ p_id: 9 });
    expect(await runner.tick()).toBe(false);
  });

  it('start/stop drains cleanly', async () => {
    const fake = fakeSupabase();
    const runner = new JobRunner({ queue: createJobQueue(fake.db), workerId: 'w', concurrency: 2, pollIntervalMs: 50, handlers: { process_audio: async () => {} } });
    runner.start();
    await new Promise((r) => setTimeout(r, 120));
    await runner.stop();
    expect(runner.status.running).toBe(false);
    expect(fake.rpcCalls.filter((c) => c.name === 'claim_job').length).toBeGreaterThanOrEqual(2);
  });
});

describe('delete_audio job', () => {
  it('removes processed and raw audio', async () => {
    const fake = fakeSupabase({
      blurbs: [{ ...baseBlurb, status: 'removed', audio_path: `blurbs/${BLURB}.m4a` }],
      files: { [`audio/blurbs/${BLURB}.m4a`]: Buffer.from('x'), [`uploads/${RAW}`]: Buffer.from('y') },
    });
    await deleteAudioJob(job({ type: 'delete_audio' }), { store: createBlurbStore(fake.db) });
    expect(fake.files.size).toBe(0);
  });
});

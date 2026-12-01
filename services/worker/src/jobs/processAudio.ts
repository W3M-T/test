import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { MIN_BLURB_MS, MAX_BLURB_MS } from '@poddn/core';
import type { Enricher } from '../ai/enrich';
import type { Moderator, ModerationResult } from '../ai/moderate';
import type { Transcriber, Transcription } from '../ai/transcribe';
import { processAudioFile } from '../audio/pipeline';
import { errorMessage, type Logger, silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';

export const RAW_BUCKET = 'uploads';
export const AUDIO_BUCKET = 'audio';
export const processedPath = (blurbId: string) => `blurbs/${blurbId}.m4a`;

export interface ProcessAudioDeps {
  store: BlurbStore;
  transcriber: Transcriber | null;
  moderator: Moderator | null;
  enricher: Enricher;
  log?: Logger;
  bitrate?: string;
}

export type ProcessOutcome = 'ready' | 'removed' | 'failed' | 'skipped';

/** A problem with the upload itself — retrying won't help. */
export class PermanentError extends Error {}

export async function processAudioJob(job: JobRow, deps: ProcessAudioDeps): Promise<ProcessOutcome> {
  const log = (deps.log ?? silentLogger).child({ job: job.id, blurb: job.blurb_id });
  if (!job.blurb_id) return 'skipped';
  const blurb = await deps.store.getBlurb(job.blurb_id);
  if (!blurb || blurb.status !== 'processing') {
    log.info('blurb no longer needs processing', { status: blurb?.status ?? 'missing' });
    return 'skipped';
  }

  const dir = await mkdtemp(join(tmpdir(), 'poddn-'));
  try {
    if (!blurb.raw_path) throw new PermanentError('Upload is missing');
    const raw = await deps.store.download(RAW_BUCKET, blurb.raw_path);
    const inputPath = join(dir, `raw${extname(blurb.raw_path) || '.m4a'}`);
    const outputPath = join(dir, 'out.m4a');
    await writeFile(inputPath, raw);

    const t0 = Date.now();
    let audio;
    try {
      audio = await processAudioFile(inputPath, outputPath, { bitrate: deps.bitrate });
    } catch (err) {
      throw new PermanentError(`Could not read the recording (${errorMessage(err)})`);
    }
    if (audio.durationMs < Math.min(MIN_BLURB_MS, 1000)) throw new PermanentError('The recording was silent');
    if (audio.durationMs > MAX_BLURB_MS + 5_000) throw new PermanentError('The recording is longer than 15 minutes');
    log.info('audio processed', { ms: Date.now() - t0, duration_ms: audio.durationMs, input_lufs: audio.inputLufs });

    const path = processedPath(blurb.id);
    await deps.store.upload(AUDIO_BUCKET, path, await readFile(outputPath), 'audio/mp4');
    const audioUrl = deps.store.publicUrl(AUDIO_BUCKET, path);

    let transcription: Transcription | null = null;
    if (deps.transcriber) {
      try {
        transcription = await deps.transcriber.transcribe(outputPath, audio.durationMs);
      } catch (err) {
        // Captions are nice-to-have; a transcription outage must not block posting.
        log.warn('transcription failed; publishing without captions', { error: errorMessage(err) });
      }
    }
    const transcript = transcription?.text?.trim() || null;

    let moderation: ModerationResult | null = null;
    if (deps.moderator && transcript) {
      try {
        moderation = await deps.moderator.moderate(transcript);
      } catch (err) {
        log.warn('moderation failed; publishing, flagged for review', { error: errorMessage(err) });
        moderation = { model: 'unavailable', flagged: true, remove: false, categories: ['moderation_unavailable'], top_scores: {} };
      }
    }

    let title = blurb.title;
    let topic = blurb.topic;
    if (transcript && (!title || !topic)) {
      const e = await deps.enricher.enrich({ transcript, caption: blurb.caption });
      title = title ?? e.title;
      topic = topic ?? e.topic;
    }

    const removed = moderation?.remove === true;
    await deps.store.updateBlurb(blurb.id, {
      status: removed ? 'removed' : 'ready',
      removed_reason: removed ? 'moderation' : null,
      audio_path: path,
      audio_url: audioUrl,
      duration_ms: audio.durationMs,
      waveform: audio.peaks,
      transcript,
      transcript_segments: transcription?.segments ?? [],
      title: title ? title.slice(0, 140) : null,
      topic,
      language: transcription?.language ?? null,
      moderation,
      processing_error: null,
    });

    try {
      await deps.store.remove(RAW_BUCKET, [blurb.raw_path]);
    } catch (err) {
      log.warn('could not delete raw upload', { error: errorMessage(err) });
    }
    log.info(removed ? 'blurb removed by moderation' : 'blurb ready', { categories: moderation?.categories ?? [] });
    return removed ? 'removed' : 'ready';
  } catch (err) {
    if (err instanceof PermanentError) {
      log.warn('permanent processing failure', { error: err.message });
      await deps.store.updateBlurb(blurb.id, { status: 'failed', processing_error: err.message.slice(0, 500) });
      return 'failed';
    }
    throw err; // transient: the runner calls fail_job, which retries with backoff
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

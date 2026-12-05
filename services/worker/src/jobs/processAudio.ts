import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { MAX_BLURB_MINUTES, MAX_BLURB_MS, MIN_BLURB_MS, SAFETY_EMAIL } from '@poddn/core';
import { type Budget, PRICES, unlimitedBudget } from '../ai/budget';
import { type Enricher, heuristicEnricher } from '../ai/enrich';
import type { ModerationResult, Moderator } from '../ai/moderate';
import type { Transcriber } from '../ai/transcribe';
import { processAudioFile } from '../audio/pipeline';
import { errorMessage, type Logger, silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';

export const RAW_BUCKET = 'uploads';
export const AUDIO_BUCKET = 'audio';
export const QUARANTINE_BUCKET = 'quarantine';
export const AUDIO_CONTENT_TYPE = 'audio/mp4';
export const processedPath = (blurbId: string) => `blurbs/${blurbId}.m4a`;

export interface ProcessAudioDeps {
  store: BlurbStore;
  transcriber: Transcriber | null;
  moderator: Moderator | null;
  enricher: Enricher;
  budget?: Budget;
  log?: Logger;
  bitrate?: string;
}

export type ProcessOutcome = 'ready' | 'held' | 'removed' | 'failed' | 'skipped';

/** Why a blurb was held for a human instead of published. */
export type HoldReason = 'moderation_unavailable' | 'moderation_error' | 'over_budget' | 'no_transcript' | 'flagged';

/** A problem with the upload itself — retrying won't help. */
export class PermanentError extends Error {}

export const HOLD_MESSAGE = 'Your blurb is being reviewed before it goes live. This usually takes less than a day.';
export const removeMessage = (categories: string[]) =>
  `Your blurb was removed because it appears to break the community guidelines${categories.length ? ` (${categories.join(', ')})` : ''}. ` +
  `If you think this is a mistake, email ${SAFETY_EMAIL}.`;

type Verdict = { kind: 'publish' } | { kind: 'hold'; reason: HoldReason } | { kind: 'remove' };

/**
 * Moderation fails closed: a blurb is only published to the public bucket after its transcript,
 * caption and title pass screening. No provider, a provider outage (after retries), being over
 * the AI budget, or having nothing to screen all hold it for human review.
 */
export async function processAudioJob(job: JobRow, deps: ProcessAudioDeps): Promise<ProcessOutcome> {
  const log = (deps.log ?? silentLogger).child({ job: job.id, blurb: job.blurb_id });
  const budget = deps.budget ?? unlimitedBudget;
  const finalAttempt = job.attempts >= job.max_attempts;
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
    if (audio.durationMs > MAX_BLURB_MS + 5_000) throw new PermanentError(`The recording is longer than ${MAX_BLURB_MINUTES} minutes`);
    log.info('audio processed', { ms: Date.now() - t0, duration_ms: audio.durationMs, input_lufs: audio.inputLufs });

    const withinBudget = await budget.allow();

    // --- transcription (checkpointed on the row so retries never pay twice — B10)
    let transcript = blurb.transcript?.trim() || null;
    let segments = blurb.transcript_segments ?? [];
    let language = blurb.language;
    if (!transcript && deps.transcriber && withinBudget) {
      try {
        const t = await deps.transcriber.transcribe(outputPath, audio.durationMs);
        const minutes = audio.durationMs / 60_000;
        await budget.record('openai', 'transcribe', minutes, minutes * PRICES.whisperPerMinute);
        transcript = t.text?.trim() || null;
        segments = t.segments ?? [];
        language = t.language ?? null;
        if (transcript) {
          await deps.store.updateBlurb(blurb.id, { transcript, transcript_segments: segments, language });
        }
      } catch (err) {
        if (!finalAttempt) throw err; // transient: retry with backoff
        log.warn('transcription failed on the final attempt; holding for review', { error: errorMessage(err) });
      }
    }

    // --- title, category and tag suggestions (only for what the author left blank)
    let title = blurb.title;
    let topic = blurb.topic;
    let tags = blurb.tags ?? [];
    if (transcript && (!title || !topic || !tags.length)) {
      const enricher = withinBudget ? deps.enricher : heuristicEnricher();
      const e = await enricher.enrich({ transcript, caption: blurb.caption });
      if (e.source === 'openai') await budget.record('openai', 'enrich', 1, PRICES.enrichPerCall);
      title = title ?? e.title;
      topic = topic ?? e.topic;
      if (!tags.length) tags = e.tags;
    }

    // --- moderation: transcript + caption + title together, fail closed
    let moderation: ModerationResult | null = null;
    let verdict: Verdict;
    if (!deps.moderator) verdict = { kind: 'hold', reason: 'moderation_unavailable' };
    else if (!withinBudget) verdict = { kind: 'hold', reason: 'over_budget' };
    else if (!transcript) verdict = { kind: 'hold', reason: 'no_transcript' };
    else {
      const text = [title, blurb.caption, transcript].filter((s): s is string => !!s?.trim()).join('\n\n');
      try {
        moderation = await deps.moderator.moderate(text);
        await budget.record('openai', 'moderation', 1, PRICES.moderationPerCall);
        verdict = moderation.remove ? { kind: 'remove' } : moderation.flagged ? { kind: 'hold', reason: 'flagged' } : { kind: 'publish' };
      } catch (err) {
        if (!finalAttempt) throw err;
        log.warn('moderation failed on the final attempt; holding for review', { error: errorMessage(err) });
        verdict = { kind: 'hold', reason: 'moderation_error' };
      }
    }

    // --- store: public bucket only when published; everything else stays private
    const path = processedPath(blurb.id);
    const bucket = verdict.kind === 'publish' ? AUDIO_BUCKET : QUARANTINE_BUCKET;
    await deps.store.upload(bucket, path, await readFile(outputPath), AUDIO_CONTENT_TYPE);

    const status = verdict.kind === 'publish' ? 'ready' : verdict.kind === 'hold' ? 'held' : 'removed';
    await deps.store.updateBlurb(blurb.id, {
      status,
      audio_bucket: bucket,
      audio_path: path,
      audio_url: verdict.kind === 'publish' ? deps.store.publicUrl(AUDIO_BUCKET, path) : null,
      held_reason: verdict.kind === 'hold' ? verdict.reason : null,
      removed_reason: verdict.kind === 'remove' ? 'moderation' : null,
      duration_ms: audio.durationMs,
      waveform: audio.peaks,
      transcript,
      transcript_segments: segments,
      title: title ? title.slice(0, 140) : null,
      topic,
      tags,
      language,
      moderation: moderation ?? (verdict.kind === 'hold' ? { held: verdict.reason } : null),
      processing_error: null,
    });

    if (verdict.kind !== 'publish') {
      const categories = moderation?.categories ?? [];
      await deps.store.rpc('log_moderation_event', {
        p_target_type: 'blurb',
        p_target_id: blurb.id,
        p_action: verdict.kind === 'remove' ? 'auto_remove' : 'auto_hold',
        p_reason: verdict.kind === 'remove' ? categories.join(', ') || 'moderation' : verdict.reason,
        p_details: moderation,
        p_message: verdict.kind === 'remove' ? removeMessage(categories) : HOLD_MESSAGE,
      });
    }

    try {
      await deps.store.remove(RAW_BUCKET, [blurb.raw_path]);
    } catch (err) {
      log.warn('could not delete raw upload', { error: errorMessage(err) });
    }
    log.info(`blurb ${status}`, {
      categories: moderation?.categories ?? [],
      ...(verdict.kind === 'hold' ? { held_reason: verdict.reason } : {}),
    });
    return status;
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

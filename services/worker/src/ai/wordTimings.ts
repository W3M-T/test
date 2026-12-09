/**
 * Backfill: add word-level timings to pods transcribed before they were kept.
 *
 * For each ready pod whose segments have no word timings, the published audio is transcribed
 * again (whisper-1, word timestamps) and the word times are attached to the segments already
 * stored. The transcript text and the segments' own times are never changed: that text was
 * moderated, and this only adds timing. Safe to run again: pods that already have word timings
 * are skipped, as are pods changed while it worked.
 *
 * Run through scripts/add-word-timings.ts. Nothing is written without `write: true`.
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasWordTimings, type TranscriptSegment } from '@poddn/core';
import { attachWordTimings } from './segments';
import type { Transcriber } from './transcribe';

export interface WordTimingPod {
  id: string;
  duration_ms: number;
  audio_bucket: string | null;
  audio_path: string | null;
  transcript: string | null;
  transcript_segments: TranscriptSegment[] | null;
}

export interface WordTimingStore {
  /** Ready pods with audio and a transcript, oldest id first, after `afterId`. */
  page(afterId: string | null, limit: number): Promise<WordTimingPod[]>;
  download(bucket: string, path: string): Promise<Buffer>;
  /** Write new segments only if the transcript is still `transcript`. False when it changed or the pod is gone. */
  saveSegments(id: string, transcript: string, segments: TranscriptSegment[]): Promise<boolean>;
}

export interface WordTimingOptions {
  /** Actually save. Without it this is a dry run: nothing is transcribed (no cost) or written. */
  write?: boolean;
  /** Stop after this many pods have been transcribed (or would be, in a dry run). */
  limit?: number;
  pageSize?: number;
  /** Only these pods. */
  ids?: readonly string[];
  log?: (line: string) => void;
}

export interface WordTimingReport {
  scanned: number;
  /** Already have word timings. */
  already: number;
  /** Nothing to time (no segments). */
  empty: number;
  /** Dry run: pods that would be transcribed, and the audio minutes that would cost. */
  wouldDo: number;
  minutes: number;
  done: number;
  /** The new transcription didn't line up with the stored text well enough to trust. */
  mismatched: number;
  /** Changed or deleted while being worked on. */
  changed: number;
  failed: number;
}

export async function addWordTimings(store: WordTimingStore, transcriber: Transcriber | null, opts: WordTimingOptions = {}): Promise<WordTimingReport> {
  const log = opts.log ?? (() => undefined);
  const limit = opts.limit ?? Number.POSITIVE_INFINITY;
  const only = opts.ids?.length ? new Set(opts.ids) : null;
  const report: WordTimingReport = { scanned: 0, already: 0, empty: 0, wouldDo: 0, minutes: 0, done: 0, mismatched: 0, changed: 0, failed: 0 };
  if (opts.write && !transcriber) throw new Error('A transcriber is needed to write word timings');
  const dir = opts.write ? await mkdtemp(join(tmpdir(), 'poddn-words-')) : null;
  try {
    let after: string | null = null;
    for (;;) {
      const page = await store.page(after, opts.pageSize ?? 100);
      if (page.length === 0) break;
      after = page.at(-1)!.id;
      for (const pod of page) {
        if (only && !only.has(pod.id)) continue;
        if (report.wouldDo + report.done + report.mismatched + report.failed >= limit) return report;
        report.scanned++;
        const segments = pod.transcript_segments ?? [];
        if (hasWordTimings(segments)) { report.already++; continue; }
        if (!pod.transcript?.trim() || segments.length === 0 || !pod.audio_bucket || !pod.audio_path) { report.empty++; continue; }
        report.minutes += pod.duration_ms / 60_000;
        if (!opts.write || !transcriber || !dir) { report.wouldDo++; continue; }
        try {
          const file = join(dir, `${pod.id}.m4a`);
          await writeFile(file, await store.download(pod.audio_bucket, pod.audio_path));
          const t = await transcriber.transcribe(file, pod.duration_ms, { alignTo: pod.transcript });
          await rm(file, { force: true });
          const timed = attachWordTimings(segments, t.words ?? []);
          if (!timed) { report.mismatched++; log(`~ ${pod.id}: new transcription didn't match the stored text; left as it is`); continue; }
          if (await store.saveSegments(pod.id, pod.transcript, timed.segments)) {
            report.done++;
            log(`✓ ${pod.id}: ${timed.matched}/${timed.total} words timed`);
          } else {
            report.changed++;
            log(`- ${pod.id}: changed meanwhile; skipped`);
          }
        } catch (err) {
          report.failed++;
          log(`✗ ${pod.id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
    return report;
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}

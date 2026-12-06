/**
 * render_video: make a pod's share video (queued when a pod goes live, when what the video shows
 * changes, or when someone asks for an out-of-date one through pod_video()).
 */
import { availableParallelism } from 'node:os';
import { formatDuration, getTopic, nameOf, type TranscriptSegment } from '@poddn/core';
import { type Logger, silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';
import { renderVideo, type RenderInput } from '../video/render';
import { AUDIO_BUCKET } from './processAudio';

export const VIDEO_BUCKET = 'videos';
export const VIDEO_CONTENT_TYPE = 'video/mp4';

/** Folder holding every version of a pod's video. By pod id only: never the author's. */
export const videoFolder = (blurbId: string) => `blurbs/${blurbId}`;
export const videoPath = (blurbId: string, key: string) => `${videoFolder(blurbId)}/${key}.mp4`;

/** video_source(): what the video shows, and the key that version is stored under. */
export interface VideoSource {
  id: string;
  eligible: boolean;
  key: string;
  current_key: string | null;
  current_path: string | null;
  title: string | null;
  topic: string | null;
  is_anonymous: boolean;
  handle: string | null;
  duration_ms: number;
  audio_path: string;
  waveform: number[] | null;
  transcript_segments: TranscriptSegment[] | null;
}

export type RenderFn = (input: RenderInput) => Promise<Buffer>;

/** Remove every version of a pod's video except `keep`. */
export async function removeVideos(store: BlurbStore, blurbId: string, keep?: string): Promise<number> {
  const stale = (await store.list(VIDEO_BUCKET, videoFolder(blurbId))).filter((p) => p !== keep);
  if (stale.length) await store.remove(VIDEO_BUCKET, stale);
  return stale.length;
}

export async function renderVideoJob(
  job: JobRow,
  deps: { store: BlurbStore; log?: Logger; render?: RenderFn },
): Promise<'rendered' | 'current' | 'skipped' | 'discarded'> {
  const log = (deps.log ?? silentLogger).child({ job: job.id, blurb: job.blurb_id });
  if (!job.blurb_id) return 'skipped';
  const src = await deps.store.rpc<VideoSource | null>('video_source', { p_id: job.blurb_id });
  if (!src || !src.eligible) {
    log.info('video skipped: pod is not public');
    return 'skipped';
  }
  if (src.current_key === src.key && src.current_path) return 'current';

  const started = Date.now();
  const timings: Record<string, number> = {};
  const topic = getTopic(src.topic);
  const audio = await deps.store.download(AUDIO_BUCKET, src.audio_path);
  timings.downloadMs = Date.now() - started;
  const mp4 = await (deps.render ?? renderVideo)({
    timings,
    title: src.title ?? '',
    who: nameOf({ handle: src.handle }, src.is_anonymous),
    category: topic?.name ?? null,
    hue: topic?.hue ?? null,
    duration: formatDuration(src.duration_ms),
    waveform: src.waveform ?? [],
    audio,
    durationMs: src.duration_ms,
    segments: src.transcript_segments,
  });

  const path = videoPath(src.id, src.key);
  const uploadStart = Date.now();
  await deps.store.upload(VIDEO_BUCKET, path, mp4, VIDEO_CONTENT_TYPE);
  timings.uploadMs = Date.now() - uploadStart;
  const url = deps.store.publicUrl(VIDEO_BUCKET, path);
  // Stored only if the pod is still public and still shows what was rendered.
  const stored = await deps.store.rpc<boolean>('finish_video', { p_id: src.id, p_key: src.key, p_path: path, p_url: url });
  const removed = await removeVideos(deps.store, src.id, stored ? path : undefined);
  log.info(stored ? 'video rendered' : 'video discarded (pod changed while rendering)', {
    ms: Date.now() - started, ...timings, cpus: availableParallelism(), bytes: mp4.length, durationMs: src.duration_ms, removedVersions: removed,
  });
  return stored ? 'rendered' : 'discarded';
}

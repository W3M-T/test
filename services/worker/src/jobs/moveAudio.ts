/**
 * Move processed audio between the public `audio` bucket and the private `quarantine` bucket.
 *   quarantine_audio — a moderator removed a published blurb
 *   publish_audio    — a moderator approved a held blurb or restored a removed one
 */
import { type Logger, silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';
import { AUDIO_BUCKET, AUDIO_CONTENT_TYPE, processedPath, QUARANTINE_BUCKET } from './processAudio';
import { removeVideos } from './renderVideo';

export async function quarantineAudioJob(job: JobRow, deps: { store: BlurbStore; log?: Logger }): Promise<'moved' | 'skipped'> {
  const log = (deps.log ?? silentLogger).child({ job: job.id, blurb: job.blurb_id });
  if (!job.blurb_id) return 'skipped';
  const blurb = await deps.store.getBlurb(job.blurb_id);
  if (!blurb || blurb.audio_bucket === QUARANTINE_BUCKET || blurb.status === 'ready') return 'skipped';
  const path = blurb.audio_path ?? processedPath(blurb.id);
  await deps.store.move(AUDIO_BUCKET, QUARANTINE_BUCKET, path, AUDIO_CONTENT_TYPE);
  // The share video is public too: it goes (it's re-rendered if the pod is restored).
  await removeVideos(deps.store, blurb.id);
  await deps.store.updateBlurb(blurb.id, { audio_bucket: QUARANTINE_BUCKET, audio_url: null, video_path: null, video_url: null, video_key: null });
  log.info('audio quarantined');
  return 'moved';
}

export async function publishAudioJob(job: JobRow, deps: { store: BlurbStore; log?: Logger }): Promise<'published' | 'skipped'> {
  const log = (deps.log ?? silentLogger).child({ job: job.id, blurb: job.blurb_id });
  if (!job.blurb_id) return 'skipped';
  const blurb = await deps.store.getBlurb(job.blurb_id);
  // Only publish what a moderator still wants published (it may have been removed again since).
  if (!blurb || blurb.status !== 'held') return 'skipped';
  const path = blurb.audio_path ?? processedPath(blurb.id);
  if (blurb.audio_bucket === QUARANTINE_BUCKET) {
    await deps.store.move(QUARANTINE_BUCKET, AUDIO_BUCKET, path, AUDIO_CONTENT_TYPE);
  }
  await deps.store.updateBlurb(blurb.id, {
    status: 'ready',
    audio_bucket: AUDIO_BUCKET,
    audio_path: path,
    audio_url: deps.store.publicUrl(AUDIO_BUCKET, path),
    held_reason: null,
    removed_reason: null,
  });
  log.info('audio published after review');
  return 'published';
}

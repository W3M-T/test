import type { Logger } from '../log';
import { errorMessage, silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';
import { AUDIO_BUCKET, processedPath, QUARANTINE_BUCKET, RAW_BUCKET } from './processAudio';
import { removeVideos } from './renderVideo';

/** Clean up storage after an author deletes a blurb (queued by delete_blurb()). */
export async function deleteAudioJob(job: JobRow, deps: { store: BlurbStore; log?: Logger }): Promise<void> {
  const log = (deps.log ?? silentLogger).child({ job: job.id, blurb: job.blurb_id });
  if (!job.blurb_id) return;
  const blurb = await deps.store.getBlurb(job.blurb_id);
  const path = blurb?.audio_path ?? processedPath(job.blurb_id);
  await deps.store.remove(AUDIO_BUCKET, [path]);
  await deps.store.remove(QUARANTINE_BUCKET, [path]);
  await removeVideos(deps.store, job.blurb_id);
  if (blurb?.raw_path) {
    try {
      await deps.store.remove(RAW_BUCKET, [blurb.raw_path]);
    } catch (err) {
      log.warn('raw upload already gone', { error: errorMessage(err) });
    }
  }
  log.info('deleted blurb audio');
}

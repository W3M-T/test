/**
 * Account deletion (queued by delete_my_account()): purge every storage object that belongs to
 * the account, then delete the auth user, which cascades every row.
 */
import { type Logger, silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';
import { AUDIO_BUCKET, QUARANTINE_BUCKET, RAW_BUCKET } from './processAudio';
import { VIDEO_BUCKET } from './renderVideo';

interface StoragePaths {
  audio: string[];
  uploads: string[];
  avatars: string[];
  videos?: string[];
}

async function removeAll(store: BlurbStore, bucket: string, paths: string[]) {
  for (let i = 0; i < paths.length; i += 100) await store.remove(bucket, paths.slice(i, i + 100));
}

export async function deleteAccountJob(job: JobRow, deps: { store: BlurbStore; log?: Logger }): Promise<'deleted' | 'skipped'> {
  const log = (deps.log ?? silentLogger).child({ job: job.id });
  const userId = String(job.payload.user_id ?? '');
  if (!userId) return 'skipped';
  const paths = await deps.store.rpc<StoragePaths>('account_storage_paths', { p_user_id: userId });
  // Processed audio may sit in either bucket depending on moderation state.
  await removeAll(deps.store, AUDIO_BUCKET, paths.audio ?? []);
  await removeAll(deps.store, QUARANTINE_BUCKET, paths.audio ?? []);
  await removeAll(deps.store, RAW_BUCKET, paths.uploads ?? []);
  await removeAll(deps.store, 'avatars', paths.avatars ?? []);
  await removeAll(deps.store, VIDEO_BUCKET, paths.videos ?? []);
  await deps.store.rpc('finish_account_deletion', { p_user_id: userId });
  log.info('account deleted', {
    audio: paths.audio?.length ?? 0, uploads: paths.uploads?.length ?? 0, avatars: paths.avatars?.length ?? 0, videos: paths.videos?.length ?? 0,
  });
  return 'deleted';
}

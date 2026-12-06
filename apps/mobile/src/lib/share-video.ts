/** Share a pod as its captioned vertical video (rendered by the worker; see pod_video()). */
import * as Sharing from 'expo-sharing';
import { File, Paths } from 'expo-file-system';
import type { PoddnApi, PodVideo } from './api/types';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ask for the video and poll while it renders (a 3-minute pod takes well under a minute). */
export async function waitForVideo(api: Pick<PoddnApi, 'podVideo'>, blurbId: string, onRendering?: () => void, timeoutMs = 150_000): Promise<PodVideo> {
  const deadline = Date.now() + timeoutMs;
  let told = false;
  for (;;) {
    const v = await api.podVideo(blurbId).catch((): PodVideo => ({ status: 'unavailable' }));
    if (v.status !== 'rendering') return v;
    if (!told) { onRendering?.(); told = true; }
    if (Date.now() + 3000 > deadline) return { status: 'unavailable' };
    await wait(3000);
  }
}

/** Download the video and open the system share sheet with it. Resolves false if there's no video. */
export async function shareVideo(api: Pick<PoddnApi, 'podVideo'>, blurbId: string, onRendering?: () => void): Promise<boolean> {
  const v = await waitForVideo(api, blurbId, onRendering);
  if (v.status !== 'ready') return false;
  if (!(await Sharing.isAvailableAsync())) return false;
  const file = new File(Paths.cache, `poddn-${blurbId}.mp4`);
  if (file.exists) file.delete();
  const saved = await File.downloadFileAsync(v.url, file);
  await Sharing.shareAsync(saved.uri, { mimeType: 'video/mp4', UTI: 'public.mpeg-4', dialogTitle: 'Share this pod' });
  return true;
}

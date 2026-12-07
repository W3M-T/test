/**
 * Share videos: a pod as a captioned vertical MP4 (rendered by the worker, see render_video).
 * pod_video() returns it to the pod's owner, or queues a render and says 'rendering'; we poll until
 * it's ready. Anyone else gets 'owner_only' and shares the link instead.
 */
import { browserSupabase } from './client-data';

/**
 * 'owner_only': only the pod's author can download or share its video; visitors share the link.
 * 'unavailable': you're the owner but there's no video (none can be made, or it took too long).
 * 'error': we couldn't ask (offline, demo, server error), so we don't know whose pod it is either.
 */
export type PodVideo = { status: 'ready'; url: string } | { status: 'rendering' } | { status: 'unavailable' } | { status: 'owner_only' } | { status: 'error' };

export async function podVideo(id: string): Promise<PodVideo> {
  const sb = browserSupabase();
  if (!sb) return { status: 'error' };
  const { data, error } = await sb.rpc('pod_video', { p_id: id });
  if (error || !data || typeof data !== 'object') return { status: 'error' };
  const d = data as { status?: string; url?: string };
  if (d.status === 'ready' && d.url) return { status: 'ready', url: d.url };
  if (d.status === 'rendering') return { status: 'rendering' };
  if (d.status === 'owner_only') return { status: 'owner_only' };
  return { status: 'unavailable' };
}

export interface WaitOptions {
  get?: (id: string) => Promise<PodVideo>;
  sleep?: (ms: number) => Promise<void>;
  intervalMs?: number;
  /** A 3-minute pod renders in well under a minute; give up after this. */
  timeoutMs?: number;
  signal?: AbortSignal;
  onStatus?: (v: PodVideo) => void;
}

/** Ask for the video and poll while it renders. Resolves 'unavailable' on timeout ('error' on abort). */
export async function waitForVideo(id: string, opts: WaitOptions = {}): Promise<PodVideo> {
  const get = opts.get ?? podVideo;
  const sleep = opts.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const interval = opts.intervalMs ?? 3000;
  const deadline = Date.now() + (opts.timeoutMs ?? 150_000);
  let rendering = false;
  for (;;) {
    if (opts.signal?.aborted) return { status: 'error' };
    let v = await get(id).catch((): PodVideo => ({ status: 'error' }));
    // Once it said 'rendering' we know it's the owner's pod: a later failure means no video, not "unknown".
    if (v.status === 'error' && rendering) v = { status: 'unavailable' };
    if (v.status === 'rendering') rendering = true;
    opts.onStatus?.(v);
    if (v.status !== 'rendering') return v;
    if (Date.now() + interval > deadline) return { status: 'unavailable' };
    await sleep(interval);
  }
}

/** "poddn-bedtime-is-breaking-me.mp4" */
export function videoFileName(title: string | null | undefined, id: string): string {
  const slug = (title ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/g, '');
  return `poddn-${slug || id.slice(0, 8)}.mp4`;
}

export async function fetchVideoFile(url: string, name: string, signal?: AbortSignal): Promise<File> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`video ${res.status}`);
  return new File([await res.blob()], name, { type: 'video/mp4' });
}

/** True where the browser can hand a video file to other apps (iOS/Android share sheet). */
export function canShareFile(file: File): boolean {
  try {
    return typeof navigator !== 'undefined' && !!navigator.canShare && navigator.canShare({ files: [file] });
  } catch {
    return false;
  }
}

/** Probe with a tiny file before the real one is downloaded. */
export function canShareVideos(): boolean {
  if (typeof File === 'undefined') return false;
  return canShareFile(new File([new Uint8Array(1)], 'probe.mp4', { type: 'video/mp4' }));
}

export function saveFile(file: File) {
  const href = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = href;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

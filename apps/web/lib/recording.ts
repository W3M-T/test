/**
 * Web recording → a pod. Same path as the phone app: the audio goes to the private `uploads`
 * bucket under the author's folder, then create_blurb() queues it for the worker (clean-up,
 * captions, safety check, publish). Pure + injected, so it's unit-tested.
 */
import { cleanTags, MAX_BLURB_MINUTES, MAX_BLURB_MS, MIN_BLURB_MS } from '@poddn/core';

/** Preference order: Chrome/Edge/Android → webm/opus, Safari/iOS → mp4/aac, Firefox → ogg/opus. */
export const RECORDER_TYPES = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'] as const;

export function pickMimeType(isSupported: (type: string) => boolean): string | null {
  return RECORDER_TYPES.find((t) => { try { return isSupported(t); } catch { return false; } }) ?? null;
}

/** "audio/webm;codecs=opus" → "audio/webm" (the storage bucket checks the bare type). */
export function baseMime(mime: string | null | undefined): string {
  const m = (mime ?? '').split(';')[0]!.trim().toLowerCase();
  return m || 'audio/webm';
}

const EXT: Record<string, string> = { 'audio/webm': 'webm', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/wav': 'wav' };
export const uploadPath = (uid: string, id: string, mime: string) => `${uid}/${id}.${EXT[baseMime(mime)] ?? 'webm'}`;

/** `maxMs`: the recorder's cap (pods MAX_BLURB_MS, voice replies REPLY_MAX_MS). */
export function durationProblem(ms: number, maxMs: number = MAX_BLURB_MS): string | null {
  if (ms < MIN_BLURB_MS) return `That was under ${MIN_BLURB_MS / 1000} seconds. Hold on a little longer.`;
  if (ms > maxMs + 1500) {
    return maxMs === MAX_BLURB_MS ? `Pods can be up to ${MAX_BLURB_MINUTES} minutes.` : `Replies can be up to ${Math.round(maxMs / 1000)} seconds.`;
  }
  return null;
}

/** getUserMedia failures, in words people can act on. */
export function micError(e: unknown): string {
  const name = (e as { name?: string })?.name ?? '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Poddn needs your microphone. Allow it in your browser’s site settings (the icon next to the address), then try again.';
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone found. Plug one in or try another device.';
  if (name === 'NotReadableError') return 'Your microphone is busy in another app. Close it there and try again.';
  return 'We couldn’t start the microphone. Try again.';
}

/** 4_200 → "0:04" */
export function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

type Err = { message: string; code?: string } | null;
export interface PodClient {
  storage: { from(bucket: string): { upload(path: string, body: Blob, opts: { contentType: string; upsert: boolean }): Promise<{ error: Err }> } };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ error: Err }>;
}

export interface PodDraft {
  uid: string; id: string; blob: Blob; mime: string; durationMs: number;
  caption?: string | null;
  /** Category: venting | tips | wins (null: Poddn picks). */
  topic?: string | null;
  /** Up to 5 tag slugs (none: Poddn picks). */
  tags?: string[];
  isAnonymous?: boolean;
  /** A voice reply: the pod it answers. */
  parentId?: string | null;
  /** A reply that's also shown in the main feed (a duet). Only with parentId. */
  isDuet?: boolean;
  /** The recorder's cap, for the length check (default MAX_BLURB_MS). */
  maxMs?: number;
}

export function friendlyPostError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('finish') && m.includes('profile') || m.includes('onboard')) return 'Finish setting up your profile first.';
  if (m.includes('too fast') || m.includes('rate')) return 'You’re posting fast. Give it a little while and try again.';
  if (m.includes('mime') || m.includes('invalid_mime') || m.includes('not supported')) return 'This browser recorded in a format we can’t take yet. Try Chrome or Safari.';
  if (m.includes('payload too large') || m.includes('exceeded the maximum')) return 'That recording is too big to upload.';
  if (m.includes('failed to fetch') || m.includes('network')) return 'You look offline. Check your connection and press Post again.';
  if (m.includes('jwt') || m.includes('not authenticated') || m.includes('sign in')) return 'Your session expired. Log in again, then press Post.';
  if (m.includes('reply to that pod')) return 'You can’t reply to that pod. It may have been removed.';
  return message;
}

/** Upload, then create the pod. Safe to retry with the same draft id (both steps are idempotent). */
export async function publishPod(sb: PodClient, d: PodDraft): Promise<{ ok: true } | { ok: false; error: string }> {
  const problem = durationProblem(d.durationMs, d.maxMs);
  if (problem) return { ok: false, error: problem };
  const contentType = baseMime(d.mime);
  const path = uploadPath(d.uid, d.id, contentType);
  // supabase-js sends a Blob as multipart and uses the Blob's own type (e.g. "audio/webm;codecs=opus"),
  // which the bucket's allow-list rejects, so re-label it with the bare type first.
  const body = d.blob.type === contentType ? d.blob : new Blob([d.blob], { type: contentType });
  const up = await sb.storage.from('uploads').upload(path, body, { contentType, upsert: true });
  if (up.error) return { ok: false, error: friendlyPostError(up.error.message) };
  const { error } = await sb.rpc('create_blurb', {
    p_id: d.id,
    p_raw_path: path,
    p_duration_ms: Math.min(Math.round(d.durationMs), MAX_BLURB_MS),
    p_caption: d.caption?.trim() || null,
    p_topic: d.topic ?? null,
    p_is_anonymous: !!d.isAnonymous,
    p_tags: cleanTags(d.tags),
    ...(d.parentId ? { p_parent_id: d.parentId, p_is_duet: !!d.isDuet } : {}),
  });
  if (error && !/duplicate key|already exists/i.test(error.message)) return { ok: false, error: friendlyPostError(error.message) };
  return { ok: true };
}

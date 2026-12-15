'use client';
/**
 * WWTB chat photos in the browser: shrink and re-encode before upload (which also drops EXIF data
 * such as location), upload into the private 'wwtb-chat' bucket under the sender's own folder, and
 * show them through short-lived signed links (cached until shortly before they expire).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { appUser, isEmbedded } from './embedded';
import type { ChatImage } from './types';

export const CHAT_BUCKET = 'wwtb-chat';
const MAX_EDGE = 1600;
const MAX_BYTES = 6 * 1024 * 1024;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/heic', 'image/heif'];

export class PhotoError extends Error {}

async function decode(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // fall back to an <img> below
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return { source: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** A photo ready to upload: JPEG at most 1600 px on its long edge (GIFs kept as they are, to stay animated). */
export async function preparePhoto(file: File): Promise<{ blob: Blob; ext: 'jpg' | 'gif'; type: string; w: number; h: number }> {
  if (file.type && !ACCEPTED.includes(file.type)) throw new PhotoError('Photos only: JPEG, PNG, GIF or WebP.');
  if (file.type === 'image/gif') {
    if (file.size > MAX_BYTES) throw new PhotoError('GIFs can be up to 6 MB.');
    const { width, height, close } = await decode(file);
    close?.();
    return { blob: file, ext: 'gif', type: 'image/gif', w: width, h: height };
  }
  let decoded;
  try {
    decoded = await decode(file);
  } catch {
    throw new PhotoError('That photo couldn’t be opened. Try a JPEG or PNG.');
  }
  const scale = Math.min(1, MAX_EDGE / Math.max(decoded.width, decoded.height));
  const w = Math.max(1, Math.round(decoded.width * scale));
  const h = Math.max(1, Math.round(decoded.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new PhotoError('Photos aren’t supported in this browser.');
  ctx.fillStyle = '#111';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(decoded.source, 0, 0, w, h);
  decoded.close?.();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85));
  if (!blob) throw new PhotoError('That photo couldn’t be prepared. Try another.');
  if (blob.size > MAX_BYTES) throw new PhotoError('That photo is too large.');
  return { blob, ext: 'jpg', type: 'image/jpeg', w, h };
}

/** Uploads a prepared photo into the sender's folder; resolves to what the message stores. */
export async function uploadPhoto(sb: SupabaseClient, file: File): Promise<ChatImage> {
  // Inside the Poddn app the client has no auth session of its own: the app's token says who this is.
  const uid = isEmbedded() ? appUser()?.id : (await sb.auth.getSession()).data.session?.user.id;
  if (!uid) throw new PhotoError('Sign in again to send photos.');
  const p = await preparePhoto(file);
  const path = `${uid}/${crypto.randomUUID()}.${p.ext}`;
  const { error } = await sb.storage.from(CHAT_BUCKET).upload(path, p.blob, { contentType: p.type, upsert: false, cacheControl: '31536000' });
  if (error) throw new PhotoError('The photo didn’t upload. Check your connection and try again.');
  return { path, w: p.w, h: p.h };
}

/** Removes your own uploaded photo (a photo taken off before sending, or a deleted message's). */
export async function removePhotos(sb: SupabaseClient, paths: string[]): Promise<void> {
  if (paths.length) await sb.storage.from(CHAT_BUCKET).remove(paths).catch(() => undefined);
}

// ------------------------------------------------------------------ signed links
const cache = new Map<string, { url: string; until: number }>();
const TTL = 60 * 60;

/** Signed links for these paths, from the cache when still good for 5 minutes or more. */
export async function signedUrls(sb: SupabaseClient, paths: string[]): Promise<Map<string, string>> {
  const now = Date.now();
  const out = new Map<string, string>();
  const missing: string[] = [];
  for (const p of new Set(paths)) {
    const hit = cache.get(p);
    if (hit && hit.until - now > 5 * 60_000) out.set(p, hit.url);
    else missing.push(p);
  }
  if (missing.length) {
    const { data } = await sb.storage.from(CHAT_BUCKET).createSignedUrls(missing, TTL);
    for (const row of data ?? []) {
      if (row.path && row.signedUrl) {
        cache.set(row.path, { url: row.signedUrl, until: now + TTL * 1000 });
        out.set(row.path, row.signedUrl);
      }
    }
  }
  return out;
}

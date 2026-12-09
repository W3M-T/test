import { normalizeLinks, type LinkDraft } from '@poddn/core';

/**
 * Editing your own profile photo, bio and links on the web. Pure + injectable so the rules are unit-tested.
 * The database enforces the real limits: bio ≤ 160 characters, photos only from the person's own
 * avatars/<uid>/ folder, links only as canonical https URLs to the right site, and only their own
 * row (RLS). Changes are screened by the worker.
 * Same file naming as the phone app: avatars/<uid>/avatar-<timestamp>.jpg.
 */
export const BIO_MAX = 160;
export const AVATAR_BUCKET = 'avatars';
/** What people can pick (HEIC: iPhones; iOS converts it, other browsers try to read it). */
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
/** Generous limit on the picked file; what we upload is a ~512 px JPEG well under the 5 MB bucket cap. */
export const PHOTO_PICK_MAX_BYTES = 20 * 1024 * 1024;

type Err = { message: string } | null;
export interface ProfileClient {
  from(table: 'profiles'): { update(patch: Record<string, unknown>): { eq(col: 'id', id: string): PromiseLike<{ error: Err }> } };
  storage: {
    from(bucket: string): {
      upload(path: string, body: Blob, opts: { contentType: string; upsert: boolean; cacheControl?: string }): PromiseLike<{ error: Err }>;
      getPublicUrl(path: string): { data: { publicUrl: string } };
      list(folder: string): PromiseLike<{ data: { name: string }[] | null; error: Err }>;
      remove(paths: string[]): PromiseLike<{ error: Err }>;
    };
  };
}

export type EditResult = { ok: true } | { ok: false; message: string };

/** Counts characters the way Postgres does (code points), so emoji don't trip the limit early. */
export function bioLength(text: string): number {
  return [...text].length;
}

/** Trim, drop runs of blank lines; empty means "no bio". */
export function cleanBio(text: string): string | null {
  const t = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  return t ? t : null;
}

export function bioProblem(text: string): string | null {
  const n = bioLength(cleanBio(text) ?? '');
  return n > BIO_MAX ? `Keep your bio to ${BIO_MAX} characters (${n} now).` : null;
}

export function photoProblem(file: { type: string; size: number }): string | null {
  if (!PHOTO_TYPES.includes(file.type)) return 'Choose a JPEG, PNG or WebP photo.';
  if (file.size > PHOTO_PICK_MAX_BYTES) return 'That photo is too big. Choose one under 20 MB.';
  return null;
}

export function avatarPath(userId: string, now: number = Date.now()): string {
  return `${userId}/avatar-${now}.jpg`;
}

export async function saveBio(sb: ProfileClient, userId: string, text: string): Promise<EditResult> {
  const problem = bioProblem(text);
  if (problem) return { ok: false, message: problem };
  const { error } = await sb.from('profiles').update({ bio: cleanBio(text) }).eq('id', userId);
  return error ? { ok: false, message: error.message } : { ok: true };
}

/**
 * Save the website and socials as typed (usernames or links; empty means "not listed"). Nothing is
 * sent unless every field is fine; the database checks the canonical URLs again.
 */
export async function saveLinks(sb: ProfileClient, userId: string, draft: LinkDraft): Promise<EditResult> {
  const links = normalizeLinks(draft);
  if (!links.ok) return { ok: false, message: links.problem ?? Object.values(links.errors)[0] ?? 'Check your links.' };
  const { error } = await sb.from('profiles').update({ website: links.website, socials: links.socials }).eq('id', userId);
  if (!error) return { ok: true };
  // The database refused a link, or doesn't have the link columns yet.
  const message = /website|socials|schema cache/i.test(error.message) ? 'Your links can’t be saved right now. Try again later.' : error.message;
  return { ok: false, message };
}

/** Deletes every file in the person's folder except `keep`. Best effort: the profile is already right. */
async function pruneFolder(sb: ProfileClient, userId: string, keep: string | null) {
  const bucket = sb.storage.from(AVATAR_BUCKET);
  const { data } = await bucket.list(userId);
  const stale = (data ?? []).map((f) => `${userId}/${f.name}`).filter((p) => p !== keep);
  if (stale.length) await bucket.remove(stale);
}

/** Upload a prepared JPEG, point the profile at it, then delete older photos. */
export async function savePhoto(sb: ProfileClient, userId: string, jpeg: Blob, now: number = Date.now()): Promise<EditResult & { url?: string }> {
  const path = avatarPath(userId, now);
  const bucket = sb.storage.from(AVATAR_BUCKET);
  const up = await bucket.upload(path, jpeg, { contentType: 'image/jpeg', upsert: false, cacheControl: '31536000' });
  if (up.error) return { ok: false, message: up.error.message };
  const url = bucket.getPublicUrl(path).data.publicUrl;
  const { error } = await sb.from('profiles').update({ avatar_url: url }).eq('id', userId);
  if (error) {
    await bucket.remove([path]);
    return { ok: false, message: error.message };
  }
  await pruneFolder(sb, userId, path).catch(() => {});
  return { ok: true, url };
}

export async function removePhoto(sb: ProfileClient, userId: string): Promise<EditResult> {
  const { error } = await sb.from('profiles').update({ avatar_url: null }).eq('id', userId);
  if (error) return { ok: false, message: error.message };
  await pruneFolder(sb, userId, null).catch(() => {});
  return { ok: true };
}

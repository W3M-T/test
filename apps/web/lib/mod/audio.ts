/**
 * GET /api/mod/audio?blurb_id=… — a short-lived signed URL for a blurb's audio, for moderators.
 * Held and removed audio lives in the private `quarantine` bucket, so it can't be fetched
 * publicly. Authorization: the caller's Supabase access token (Bearer), checked by calling
 * am_i_moderator() *as that user*; signing uses the service role only after that passes.
 */
export const SIGNED_URL_TTL_SECONDS = 300;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ModAudioDeps {
  /** true / false for a valid token; null when the token is invalid or expired. */
  isModerator(accessToken: string): Promise<boolean | null>;
  /** Signed URL, or null when the object doesn't exist in that bucket. */
  signUrl(bucket: 'quarantine' | 'audio', path: string, ttlSeconds: number): Promise<string | null>;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

export function audioObjectPath(blurbId: string): string {
  return `blurbs/${blurbId}.m4a`;
}

export async function handleModAudio(req: Request, deps: ModAudioDeps | null): Promise<Response> {
  const m = (req.headers.get('authorization') ?? '').match(/^Bearer\s+(.+)$/i);
  const token = m?.[1]?.trim();
  if (!token) return json({ error: 'Sign in as a moderator.' }, 401);
  const blurbId = new URL(req.url).searchParams.get('blurb_id') ?? '';
  if (!UUID.test(blurbId)) return json({ error: 'blurb_id must be a UUID.' }, 400);
  if (!deps) return json({ error: 'Moderation audio needs SUPABASE_SERVICE_ROLE_KEY on the server.' }, 503);

  const mod = await deps.isModerator(token).catch(() => null);
  if (mod === null) return json({ error: 'Your session expired. Sign in again.' }, 401);
  if (!mod) return json({ error: 'Moderators only.' }, 403);

  const path = audioObjectPath(blurbId);
  for (const bucket of ['quarantine', 'audio'] as const) {
    const url = await deps.signUrl(bucket, path, SIGNED_URL_TTL_SECONDS).catch(() => null);
    if (url) return json({ url, bucket, expires_in: SIGNED_URL_TTL_SECONDS });
  }
  return json({ error: 'No audio stored for this blurb.' }, 404);
}

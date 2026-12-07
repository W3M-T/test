/**
 * Poddn Device API handlers (contract: packages/core/src/api.ts).
 * Pure functions of (Request, deps) so they're unit-testable without Next.
 */
import {
  confirmationFor, parseVoiceCommand, spokenPairingCode, whoIsThis,
  type CommandRequest, type CommandResponse, type DeviceKind, type FeedMode, type FeedResponse,
  type ListenRequest, type ListenSource, type PairPollRequest, type PairPollResponse,
  type PairStartRequest, type PairStartResponse, isTopicSlug,
} from '@poddn/core';
import { clientIp } from '../auth-server/supabase';
import type { DeviceStore } from '../store';
import { deviceUser, randomSecret, sha256Hex } from './auth';
import { apiError, guard, json, NotFoundError, readJson, UUID_RE } from './http';
import { toDeviceBlurb } from './present';

export interface DeviceDeps {
  store: DeviceStore;
  siteUrl: string;
  /** Injected for tests. */
  secret?: () => string;
  /**
   * Throttle for the unauthenticated pairing endpoints (auth_attempt_allowed: records the attempt
   * and says whether the caller is still under both hourly limits). Absent = no throttle.
   */
  allow?: (kind: PairThrottleKind, key: string, ip: string | null, perKey: number, perIp: number) => Promise<boolean>;
}

export type PairThrottleKind = 'device_pair_start' | 'device_pair_poll';

/**
 * Per hour. A pairing code lives 10 minutes; a device polling every 2 s makes ~300 polls for one
 * link, so the poll limits leave room for that (and a few devices behind one address).
 */
export const PAIR_LIMITS = {
  device_pair_start: { perKey: 20, perIp: 20 },
  device_pair_poll: { perKey: 400, perIp: 1200 },
} as const;

const PAIR_TOO_MANY = 'Too many pairing attempts from this network. Wait a few minutes and try again.';

/** Key: the caller's IP for start (the only thing we know), the link for poll. */
async function pairAllowed(req: Request, deps: DeviceDeps, kind: PairThrottleKind, key?: string): Promise<boolean> {
  if (!deps.allow) return true;
  const ip = clientIp(req);
  const { perKey, perIp } = PAIR_LIMITS[kind];
  return deps.allow(kind, key ?? `ip:${ip ?? 'unknown'}`, ip, perKey, perIp);
}

const FEED_MODES: FeedMode[] = ['for_you', 'following', 'trending', 'topic'];
const DEVICE_KINDS: DeviceKind[] = ['alexa', 'glasses', 'vr', 'web', 'other'];
const LISTEN_SOURCES: ListenSource[] = ['feed', 'profile', 'thread', 'search', 'share', 'alexa', 'glasses', 'web', 'vr'];

const LINK_FIRST = 'Link this device to your Poddn account first. Open Poddn on your phone, go to Settings, then Devices.';

async function requireUser(req: Request, deps: DeviceDeps): Promise<string | Response> {
  if (!deps.store.writable) {
    return apiError('unauthorized', 'This Poddn deployment is running in demo mode, so devices can listen but not save anything.');
  }
  const user = await deviceUser(req, deps.store);
  return user ?? apiError('unauthorized', 'Missing or invalid device token. Pair this device to get one.');
}

// ------------------------------------------------------------------ reads

export function getFeed(req: Request, deps: DeviceDeps) {
  return guard(async () => {
    const url = new URL(req.url);
    const modeParam = (url.searchParams.get('mode') ?? 'for_you') as FeedMode;
    const topic = url.searchParams.get('topic') || null; // ?topic= (empty) means no topic
    if (!FEED_MODES.includes(modeParam)) return apiError('bad_request', `mode must be one of ${FEED_MODES.join(', ')}`);
    if (topic && !isTopicSlug(topic)) return apiError('bad_request', 'Unknown topic.');
    const mode: FeedMode = topic && modeParam === 'for_you' ? 'topic' : modeParam;
    const limit = Math.max(1, Math.min(Number(url.searchParams.get('limit') ?? 10) || 10, 50));
    const exclude = (url.searchParams.get('exclude') ?? '').split(',').map((s) => s.trim()).filter((s) => UUID_RE.test(s)).slice(0, 200);
    const before = url.searchParams.get('before');
    const viewer = await deviceUser(req, deps.store);
    const items = await deps.store.feed({ mode, topic, limit, exclude, before }, viewer);
    const body: FeedResponse = { items: items.map((b) => toDeviceBlurb(b, deps.siteUrl)), mode, topic };
    return json(body);
  });
}

export function getBlurb(req: Request, deps: DeviceDeps, id: string) {
  return guard(async () => {
    if (!UUID_RE.test(id)) return apiError('bad_request', 'Invalid pod id.');
    const viewer = await deviceUser(req, deps.store);
    const b = await deps.store.blurb(id, viewer);
    if (!b) return apiError('not_found', 'Pod not found.');
    const replies = await deps.store.replies(id, viewer);
    return json({ item: toDeviceBlurb(b, deps.siteUrl), replies: replies.map((r) => toDeviceBlurb(r, deps.siteUrl)) });
  });
}

export function getComments(req: Request, deps: DeviceDeps, id: string) {
  return guard(async () => {
    if (!UUID_RE.test(id)) return apiError('bad_request', 'Invalid pod id.');
    const viewer = await deviceUser(req, deps.store);
    return json({ items: await deps.store.comments(id, viewer) });
  });
}

export function getMe(req: Request, deps: DeviceDeps) {
  return guard(async () => {
    const user = await requireUser(req, deps);
    if (user instanceof Response) return user;
    const profile = await deps.store.profile(user, user);
    if (!profile) return apiError('not_found', 'Profile not found.');
    return json({ profile });
  });
}

// ------------------------------------------------------------------ writes

async function toggle(
  req: Request, deps: DeviceDeps, id: string, on: boolean,
  action: (store: DeviceStore, user: string, id: string, on: boolean) => Promise<void>,
) {
  if (!UUID_RE.test(id)) return apiError('bad_request', 'Invalid id.');
  const user = await requireUser(req, deps);
  if (user instanceof Response) return user;
  await action(deps.store, user, id, on);
  return json({ ok: true, on });
}

async function bodyOn(req: Request): Promise<boolean> {
  if (req.method === 'DELETE') return false;
  const body = await readJson<{ on: boolean }>(req);
  return body.on !== false;
}

export function postLike(req: Request, deps: DeviceDeps, id: string) {
  return guard(async () => {
    const on = await bodyOn(req);
    return toggle(req, deps, id, on, async (store, user, bid, value) => {
      if (value && !(await store.blurb(bid, user))) throw new NotFoundError('Pod not found.');
      await store.setLike(user, bid, value);
    });
  });
}

export function postSave(req: Request, deps: DeviceDeps, id: string) {
  return guard(async () => {
    const on = await bodyOn(req);
    return toggle(req, deps, id, on, async (store, user, bid, value) => {
      if (value && !(await store.blurb(bid, user))) throw new NotFoundError('Pod not found.');
      await store.setSave(user, bid, value);
    });
  });
}

export function postFollow(req: Request, deps: DeviceDeps, profileId: string) {
  return guard(async () => {
    const raw = req.method === 'DELETE' ? {} : await readJson<{ on: boolean; source_blurb_id: string }>(req);
    const on = req.method !== 'DELETE' && raw.on !== false;
    const source = typeof raw.source_blurb_id === 'string' && UUID_RE.test(raw.source_blurb_id) ? raw.source_blurb_id : null;
    return toggle(req, deps, profileId, on, (store, user, pid, value) => store.setFollow(user, pid, value, source));
  });
}

export function postComment(req: Request, deps: DeviceDeps, id: string) {
  return guard(async () => {
    if (!UUID_RE.test(id)) return apiError('bad_request', 'Invalid pod id.');
    const { body } = await readJson<{ body: string }>(req);
    const text = typeof body === 'string' ? body.trim() : '';
    if (!text) return apiError('bad_request', 'Comment body is required.');
    const user = await requireUser(req, deps);
    if (user instanceof Response) return user;
    if (!(await deps.store.blurb(id, user))) return apiError('not_found', 'Pod not found.');
    // Device API callers are Poddn companion apps (glasses, VR, …), not the website; the Alexa
    // skill posts through lib/alexa with 'alexa'.
    const comment = await deps.store.addComment(user, id, text.slice(0, 500), 'app');
    return json({ item: comment }, 201);
  });
}

export function postListen(req: Request, deps: DeviceDeps, id: string) {
  return guard(async () => {
    if (!UUID_RE.test(id)) return apiError('bad_request', 'Invalid pod id.');
    const body = await readJson<ListenRequest>(req);
    const listened = Number(body.listened_ms);
    if (!Number.isFinite(listened) || listened < 0) return apiError('bad_request', 'listened_ms must be a non-negative number.');
    const source = LISTEN_SOURCES.includes(body.source as ListenSource) ? (body.source as ListenSource) : 'glasses';
    const user = await deviceUser(req, deps.store);
    const key = req.headers.get('x-listener-key');
    await deps.store.recordListen(user, id, { listened_ms: listened, completed: !!body.completed, replay: !!body.replay, source }, key);
    return json({ ok: true });
  });
}

// ------------------------------------------------------------------ voice commands

const CLIENT_ACTIONS = new Set(['next', 'previous', 'pause', 'play', 'replay', 'record', 'reply', 'speed', 'feed', 'topic']);

export function postCommand(req: Request, deps: DeviceDeps) {
  return guard(async () => {
    const body = await readJson<CommandRequest>(req);
    const text = typeof body.text === 'string' ? body.text : '';
    const cmd = parseVoiceCommand(text, body.context ?? {});
    const reply = (r: Omit<CommandResponse, 'command'>) => json({ command: cmd, ...r } satisfies CommandResponse);

    if (!cmd) {
      return reply({ speech: "Sorry, I didn't catch that. Try next, like that, or who is this.", client_action: null, ok: false });
    }
    if (CLIENT_ACTIONS.has(cmd.type)) {
      return reply({ speech: confirmationFor(cmd), client_action: cmd.type as CommandResponse['client_action'], ok: true });
    }

    const blurbId = typeof body.blurb_id === 'string' && UUID_RE.test(body.blurb_id) ? body.blurb_id : null;
    const user = await deviceUser(req, deps.store);
    const blurb = blurbId ? await deps.store.blurb(blurbId, user) : null;
    if (!blurb && ['like', 'unlike', 'save', 'follow', 'unfollow', 'who', 'share', 'read_transcript'].includes(cmd.type)) {
      return reply({ speech: 'Nothing is playing right now.', client_action: null, ok: false });
    }

    switch (cmd.type) {
      case 'who':
        return reply({ speech: whoIsThis(blurb!), client_action: null, ok: true });
      case 'read_transcript':
        return reply({ speech: (blurb!.transcript ?? 'There is no transcript for this one yet.').slice(0, 800), client_action: null, ok: true });
      case 'share':
        await deps.store.recordShare(user, blurb!.id, 'device');
        return reply({ speech: `Here's the link: ${deps.siteUrl}/b/${blurb!.id}`, client_action: null, ok: true });
      case 'like':
      case 'unlike':
      case 'save':
      case 'follow':
      case 'unfollow': {
        if (!user || !deps.store.writable) return reply({ speech: LINK_FIRST, client_action: null, ok: false });
        if (cmd.type === 'like' || cmd.type === 'unlike') await deps.store.setLike(user, blurb!.id, cmd.type === 'like');
        else if (cmd.type === 'save') await deps.store.setSave(user, blurb!.id, true);
        else {
          if (blurb!.is_anonymous || !blurb!.author.id) {
            return reply({ speech: "This one is anonymous, so you can't follow the speaker.", client_action: null, ok: false });
          }
          await deps.store.setFollow(user, blurb!.author.id, cmd.type === 'follow', blurb!.id);
        }
        return reply({ speech: confirmationFor(cmd), client_action: null, ok: true });
      }
      default:
        // stop_recording / post / cancel are local recorder steps on the device.
        return reply({ speech: confirmationFor(cmd), client_action: null, ok: true });
    }
  });
}

// ------------------------------------------------------------------ pairing

export function postPairStart(req: Request, deps: DeviceDeps) {
  return guard(async () => {
    const body = await readJson<PairStartRequest>(req);
    const kind = (body.device_kind ?? 'other') as DeviceKind;
    if (!DEVICE_KINDS.includes(kind)) return apiError('bad_request', `device_kind must be one of ${DEVICE_KINDS.join(', ')}`);
    const label = typeof body.device_label === 'string' && body.device_label.trim() ? body.device_label.trim().slice(0, 60) : 'Device';
    if (!deps.store.writable) {
      return apiError('unauthorized', 'Pairing needs a live backend — this deployment is in demo mode.');
    }
    if (!(await pairAllowed(req, deps, 'device_pair_start'))) return apiError('rate_limited', PAIR_TOO_MANY);
    const secret = (deps.secret ?? randomSecret)();
    const link = await deps.store.startLink(kind, label, sha256Hex(secret), null);
    const res: PairStartResponse = {
      link_id: link.link_id,
      code: link.code,
      poll_secret: secret,
      expires_at: link.expires_at,
      speech: `Your Poddn code is ${spokenPairingCode(link.code)}. Open Poddn on your phone, go to Settings, then Devices, and enter it.`,
      link_url: `${deps.siteUrl}/link?code=${link.code}`,
    };
    return json(res, 201);
  });
}

export function postPairPoll(req: Request, deps: DeviceDeps) {
  return guard(async () => {
    const body = await readJson<PairPollRequest>(req);
    if (typeof body.link_id !== 'string' || !UUID_RE.test(body.link_id) || typeof body.poll_secret !== 'string' || !body.poll_secret) {
      return apiError('bad_request', 'link_id and poll_secret are required.');
    }
    if (!deps.store.writable) return apiError('unauthorized', 'Pairing needs a live backend — this deployment is in demo mode.');
    if (!(await pairAllowed(req, deps, 'device_pair_poll', `link:${body.link_id}`))) return apiError('rate_limited', PAIR_TOO_MANY);
    const token = (deps.secret ?? randomSecret)();
    const res = await deps.store.pollLink(body.link_id, sha256Hex(body.poll_secret), sha256Hex(token));
    let out: PairPollResponse;
    if (res.status === 'linked' && res.user) out = { status: 'linked', token, user: res.user };
    else out = { status: res.status === 'pending' ? 'pending' : 'expired' };
    return json(out);
  });
}

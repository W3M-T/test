/**
 * Server-side data access. Two implementations behind one interface:
 *  - demo: built-in sample blurbs (no backend), read-only
 *  - supabase: RPCs from supabase/migrations. Page reads use the anon key; the Device API
 *    and Alexa use the service role and act for a linked user via p_viewer / p_user_id.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { BlurbCard, Comment, DeviceKind, FeedRequest, ListenSource, Profile } from '@poddn/core';
import {
  demoBlurb, demoComments, demoFeed, demoProfile, demoProfileBlurbs, demoReplies, demoSearch,
} from './demo-feed';
import { isDemoMode, publicEnv, serverEnv } from './env';
import { isPublicBlurb, publicBlurbs, visibleComments } from './visibility';

export type ProfileTab = 'blurbs' | 'replies' | 'saved';

export interface ReadStore {
  readonly mode: 'demo' | 'supabase';
  feed(req: FeedRequest, viewer?: string | null): Promise<BlurbCard[]>;
  blurb(id: string, viewer?: string | null): Promise<BlurbCard | null>;
  replies(id: string, viewer?: string | null): Promise<BlurbCard[]>;
  profile(handleOrId: string, viewer?: string | null): Promise<Profile | null>;
  profileBlurbs(profileId: string, tab: ProfileTab, viewer?: string | null): Promise<BlurbCard[]>;
  comments(blurbId: string, viewer?: string | null): Promise<Comment[]>;
  search(q: string, viewer?: string | null): Promise<BlurbCard[]>;
}

export interface ListenInput {
  listened_ms: number;
  completed: boolean;
  replay?: boolean;
  source?: ListenSource;
}

export interface DeviceStore extends ReadStore {
  readonly writable: boolean;
  resolveToken(tokenHash: string): Promise<string | null>;
  resolveDeviceRef(kind: DeviceKind, ref: string): Promise<string | null>;
  setLike(userId: string, blurbId: string, on: boolean): Promise<void>;
  setSave(userId: string, blurbId: string, on: boolean): Promise<void>;
  setFollow(userId: string, profileId: string, on: boolean, sourceBlurbId?: string | null): Promise<void>;
  addComment(userId: string, blurbId: string, body: string, source: 'app' | 'alexa' | 'web'): Promise<Comment>;
  recordListen(userId: string | null, blurbId: string, input: ListenInput, listenerKey?: string | null): Promise<void>;
  recordShare(userId: string | null, blurbId: string, channel: string): Promise<void>;
  startLink(kind: DeviceKind, label: string, pollSecretHash: string, deviceRef: string | null): Promise<{ link_id: string; code: string; expires_at: string }>;
  pollLink(linkId: string, pollSecretHash: string, tokenHash: string): Promise<{ status: string; user?: Pick<Profile, 'id' | 'handle' | 'display_name' | 'avatar_url'> }>;
  /**
   * Speakers can't record, so this sends a "tap to record" push to the person's phone app and
   * browsers (a reply to replyTo when given). Resolves with how many devices it reaches.
   */
  promptRecord(userId: string, replyTo: string | null, source: 'alexa' | 'device'): Promise<RecordPrompt>;
}

export interface RecordPrompt {
  app_devices: number;
  browsers: number;
  /** The pod the reply is for, when it's still up. */
  reply_to: string | null;
  /** False when nothing was sent: no devices, or one was sent seconds ago. */
  queued: boolean;
}

/** Thrown for writes the current deployment can't perform (demo mode / no service key). */
export class StoreUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StoreUnavailableError';
  }
}

/**
 * A refused database call, with its Postgres SQLSTATE or PostgREST code (53400 rate limit,
 * 42501 not allowed, 23503 missing row, P0002 not found, …) so the API can answer with the
 * right status instead of a 500.
 */
export class StoreError extends Error {
  readonly code: string | null;
  constructor(message: string, code: string | null = null) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

// ---------------------------------------------------------------------------- demo

export function demoStore(): DeviceStore {
  const unavailable = async (): Promise<never> => {
    throw new StoreUnavailableError('This Poddn deployment is running in demo mode, so nothing can be saved. Connect Supabase to enable accounts.');
  };
  return {
    mode: 'demo',
    writable: false,
    feed: async (req) => demoFeed(req),
    blurb: async (id) => demoBlurb(id),
    replies: async (id) => demoReplies(id),
    profile: async (h) => demoProfile(h),
    profileBlurbs: async (id, tab) => demoProfileBlurbs(id, tab),
    comments: async (id) => demoComments(id),
    search: async (q) => demoSearch(q),
    resolveToken: async () => null,
    resolveDeviceRef: async () => null,
    setLike: unavailable,
    setSave: unavailable,
    setFollow: unavailable,
    addComment: unavailable,
    // Listening in demo mode is fine — it's simply not recorded.
    recordListen: async () => {},
    recordShare: async () => {},
    startLink: unavailable,
    promptRecord: unavailable,
    pollLink: unavailable,
  };
}

// ---------------------------------------------------------------------------- supabase

function check<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new StoreError(res.error.message, res.error.code || null);
  return res.data;
}

export function supabaseStore(client: SupabaseClient, opts: { service: boolean }): DeviceStore {
  // Anon clients must not send p_viewer (the RPC ignores it for non-service callers anyway).
  const viewerArg = (viewer?: string | null) => (opts.service && viewer ? { p_viewer: viewer } : {});
  const needService = () => {
    if (!opts.service) throw new StoreUnavailableError('Server is missing SUPABASE_SERVICE_ROLE_KEY.');
  };

  return {
    mode: 'supabase',
    writable: opts.service,

    async feed(req, viewer) {
      return check(await client.rpc('get_feed', {
        p_mode: req.mode,
        p_topic: req.topic || null, // '' would fail the topic check
        p_limit: req.limit ?? 10,
        p_exclude: req.exclude ?? [],
        p_before: req.before ?? null,
        ...(req.tag ? { p_tag: req.tag } : {}),
        ...viewerArg(viewer),
      })).filter(isPublicBlurb) as BlurbCard[];
    },
    async blurb(id, viewer) {
      const rows = check(await client.rpc('get_blurb', { p_id: id, ...viewerArg(viewer) })) as BlurbCard[];
      const b = rows[0];
      return b && isPublicBlurb(b) ? b : null;
    },
    async replies(id, viewer) {
      return publicBlurbs(check(await client.rpc('get_replies', { p_id: id, ...viewerArg(viewer) })) as BlurbCard[]);
    },
    async profile(handleOrId, viewer) {
      return (check(await client.rpc('get_profile', { p_handle: handleOrId.replace(/^@/, ''), ...viewerArg(viewer) })) as Profile | null) ?? null;
    },
    async profileBlurbs(profileId, tab, viewer) {
      return publicBlurbs(check(await client.rpc('get_profile_blurbs', { p_profile_id: profileId, p_tab: tab, ...viewerArg(viewer) })) as BlurbCard[]);
    },
    async comments(blurbId, viewer) {
      return visibleComments(check(await client.rpc('get_comments', { p_blurb_id: blurbId, ...viewerArg(viewer) })) as Comment[]);
    },
    async search(q, viewer) {
      return publicBlurbs(check(await client.rpc('search_blurbs', { p_query: q, ...viewerArg(viewer) })) as BlurbCard[]);
    },

    async resolveToken(tokenHash) {
      needService();
      return (check(await client.rpc('resolve_device', { p_token_hash: tokenHash })) as string | null) ?? null;
    },
    async resolveDeviceRef(kind, ref) {
      needService();
      return (check(await client.rpc('resolve_device', { p_token_hash: null, p_kind: kind, p_device_ref: ref })) as string | null) ?? null;
    },
    async setLike(userId, blurbId, on) {
      needService();
      if (on) check(await client.from('likes').upsert({ user_id: userId, blurb_id: blurbId }, { ignoreDuplicates: true }));
      else check(await client.from('likes').delete().match({ user_id: userId, blurb_id: blurbId }));
    },
    async setSave(userId, blurbId, on) {
      needService();
      if (on) check(await client.from('saves').upsert({ user_id: userId, blurb_id: blurbId }, { ignoreDuplicates: true }));
      else check(await client.from('saves').delete().match({ user_id: userId, blurb_id: blurbId }));
    },
    async setFollow(userId, profileId, on, sourceBlurbId) {
      needService();
      // Business rules, not an unavailable backend: 400 / 403 through the API's error mapping.
      if (userId === profileId) throw new StoreError("You can't follow yourself.", '22023');
      if (on) {
        const blocked = check(await client.rpc('is_blocked_between', { a: userId, b: profileId })) as boolean;
        if (blocked) throw new StoreError('You can’t follow this person.', '42501');
        check(await client.from('follows').upsert(
          { follower_id: userId, followee_id: profileId, source_blurb_id: sourceBlurbId ?? null },
          { ignoreDuplicates: true },
        ));
      } else {
        check(await client.from('follows').delete().match({ follower_id: userId, followee_id: profileId }));
      }
    },
    async addComment(userId, blurbId, body, source) {
      needService();
      const row = check(await client.from('comments')
        .insert({ blurb_id: blurbId, author_id: userId, body: body.slice(0, 500), source })
        .select('id, blurb_id, body, source, created_at')
        .single()) as Omit<Comment, 'author'>;
      const p = (check(await client.rpc('get_profile', { p_handle: userId })) as Profile | null);
      return {
        ...row,
        author: {
          id: userId,
          handle: p?.handle ?? 'you',
          display_name: p?.display_name ?? 'You',
          avatar_url: p?.avatar_url ?? null,
          is_verified: p?.is_verified ?? false,
        },
      };
    },
    async recordListen(userId, blurbId, input, listenerKey) {
      check(await client.rpc('record_listen', {
        p_blurb_id: blurbId,
        p_listened_ms: Math.max(0, Math.round(input.listened_ms)),
        p_completed: input.completed,
        p_replay: input.replay ?? false,
        p_source: input.source ?? 'feed',
        p_listener_key: listenerKey ?? null,
        ...(opts.service && userId ? { p_user_id: userId } : {}),
      }));
    },
    async recordShare(userId, blurbId, channel) {
      check(await client.rpc('record_share', {
        p_blurb_id: blurbId,
        p_channel: channel,
        ...(opts.service && userId ? { p_user_id: userId } : {}),
      }));
    },
    async startLink(kind, label, pollSecretHash, deviceRef) {
      needService();
      const rows = check(await client.rpc('start_device_link', {
        p_kind: kind, p_label: label, p_poll_secret_hash: pollSecretHash, p_device_ref: deviceRef,
      })) as { link_id: string; code: string; expires_at: string }[];
      const row = rows[0];
      if (!row) throw new Error('start_device_link returned nothing');
      return row;
    },
    async pollLink(linkId, pollSecretHash, tokenHash) {
      needService();
      return check(await client.rpc('poll_device_link', {
        p_link_id: linkId, p_poll_secret_hash: pollSecretHash, p_token_hash: tokenHash,
      })) as { status: string; user?: Pick<Profile, 'id' | 'handle' | 'display_name' | 'avatar_url'> };
    },
    async promptRecord(userId, replyTo, source) {
      needService();
      return check(await client.rpc('request_record_prompt', { p_user: userId, p_reply_to: replyTo, p_source: source })) as RecordPrompt;
    },
  };
}

// ---------------------------------------------------------------------------- factories

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

/** Store for server-rendered pages: public reads with the anon key. */
export function getReadStore(): ReadStore {
  if (isDemoMode()) return demoStore();
  const env = publicEnv();
  return supabaseStore(createClient(env.supabaseUrl, env.supabaseAnonKey, NO_SESSION), { service: false });
}

let cachedDeviceStore: DeviceStore | null = null;

/** Store for the Device API and Alexa: service role, acts on behalf of linked users. */
export function getDeviceStore(): DeviceStore {
  if (cachedDeviceStore) return cachedDeviceStore;
  if (isDemoMode()) return (cachedDeviceStore = demoStore());
  const env = serverEnv();
  if (!env.serviceRoleKey) {
    const pub = publicEnv();
    return (cachedDeviceStore = supabaseStore(createClient(pub.supabaseUrl, pub.supabaseAnonKey, NO_SESSION), { service: false }));
  }
  return (cachedDeviceStore = supabaseStore(createClient(env.supabaseUrl, env.serviceRoleKey, NO_SESSION), { service: true }));
}

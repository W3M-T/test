import type {
  AppNotification, BlockedEntry, BlurbCard, Comment, FeedRequest, HandleCheck, ListenEvent, Profile, ReadEvent, ReportResult, SearchResults,
  AnonStatus,
} from '@poddn/core';
import { cleanTags, DEFAULT_EMAIL_PREFS, DEFAULT_PUSH_PREFS } from '@poddn/core';
import { TOPICS } from '@poddn/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import type { LinkedDevice, PoddnApi, ProfilePatch, ProfileTab, PublishInput, ServerSettings } from './types';

/** Error from the API with the Postgres error code (e.g. 53400 = rate limited, 42501 = not allowed). */
export class ApiError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

function check<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error) throw new ApiError(res.error.message, res.error.code);
  return res.data;
}

function isTransient(e: unknown) {
  const msg = (e as Error)?.message ?? '';
  return /network|fetch|timeout|timed out|503|502|504|ECONN|socket/i.test(msg) && !(e instanceof ApiError && e.code);
}

/** Retry transient network failures with exponential backoff (0.8s, 1.6s, 3.2s). */
async function withRetry<T>(fn: () => Promise<T>, attempts = 4): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      if (!isTransient(e) || i === attempts - 1) throw e;
      await new Promise((r) => setTimeout(r, 800 * 2 ** i));
    }
  }
  throw last;
}

async function readLocalFile(uri: string): Promise<ArrayBuffer | Blob> {
  if (Platform.OS === 'web') return (await fetch(uri)).blob();
  return new File(uri).arrayBuffer();
}

export function createSupabaseApi(sb: SupabaseClient): PoddnApi {
  const uid = async () => (await sb.auth.getSession()).data.session?.user.id ?? null;
  const requireUid = async () => {
    const id = await uid();
    if (!id) throw new Error('Sign in to do that.');
    return id;
  };
  const profileById = async (id: string): Promise<Profile | null> =>
    (check(await sb.rpc('get_profile', { p_handle: id })) as Profile | null) ?? null;

  return {
    mode: 'live',

    async currentProfile() {
      const id = await uid();
      return id ? profileById(id) : null;
    },
    onAuthChange(cb) {
      const { data } = sb.auth.onAuthStateChange(async (_event, session) => {
        cb(session ? await profileById(session.user.id) : null);
      });
      return () => data.subscription.unsubscribe();
    },
    async sendCode(email) {
      check(await sb.auth.signInWithOtp({ email, options: { shouldCreateUser: true } }));
    },
    async verifyCode(email, code) {
      const { data, error } = await sb.auth.verifyOtp({ email, token: code, type: 'email' });
      if (error || !data.user) throw new Error(error?.message ?? 'That code didn’t work.');
      const p = await profileById(data.user.id);
      if (!p) throw new Error('Profile not found.');
      return p;
    },
    async signInWithPassword(email, password) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error || !data.user) throw new Error(error?.message === 'Invalid login credentials' ? 'That email and password don’t match.' : (error?.message ?? 'Signing in didn’t work. Try again.'));
      const p = await profileById(data.user.id);
      if (!p) throw new Error('Profile not found.');
      return p;
    },
    async signInWithIdToken({ provider, token, nonce }) {
      const { data, error } = await sb.auth.signInWithIdToken({ provider, token, ...(nonce ? { nonce } : {}) });
      if (error || !data.user) throw new Error(error?.message ?? 'Signing in didn’t work. Try again.');
      const p = await profileById(data.user.id);
      if (!p) throw new Error('Profile not found.');
      return p;
    },
    async signOut() {
      await sb.auth.signOut();
    },
    async signInProviders() {
      const user = (await sb.auth.getUser()).data.user;
      if (!user) return [];
      const listed = Array.isArray(user.app_metadata?.providers) ? (user.app_metadata.providers as string[]) : [];
      return [...new Set([...listed, ...(user.identities ?? []).map((i) => i.provider)])];
    },
    async updateProfile(patch: ProfilePatch) {
      const id = await requireUid();
      const { onboarded, ...rest } = patch;
      const update: Record<string, unknown> = { ...rest };
      if (onboarded) update.onboarded_at = new Date().toISOString();
      check(await sb.from('profiles').update(update).eq('id', id));
      return (await profileById(id))!;
    },
    async checkHandle(handle) {
      return check(await sb.rpc('check_handle', { p_handle: handle })) as HandleCheck;
    },
    async uploadAvatar(localUri) {
      const userId = await requireUid();
      const path = `${userId}/avatar-${Date.now()}.jpg`;
      const body = await readLocalFile(localUri);
      check(await sb.storage.from('avatars').upload(path, body, { contentType: 'image/jpeg', upsert: true }));
      return sb.storage.from('avatars').getPublicUrl(path).data.publicUrl;
    },
    async isOnboarded() {
      const id = await uid();
      if (!id) return true;
      const { data } = await sb.from('profiles').select('onboarded_at').eq('id', id).maybeSingle();
      return !!data?.onboarded_at;
    },

    async getFeed(req: FeedRequest) {
      return check(await sb.rpc('get_feed', {
        p_mode: req.mode,
        p_topic: req.topic ?? null,
        p_limit: req.limit ?? 10,
        p_exclude: req.exclude ?? [],
        p_before: req.before ?? null,
      })) as BlurbCard[];
    },
    async getBlurb(id) {
      const rows = check(await sb.rpc('get_blurb', { p_id: id })) as BlurbCard[];
      return rows[0] ?? null;
    },
    async getReplies(id) {
      return check(await sb.rpc('get_replies', { p_id: id })) as BlurbCard[];
    },
    async getProfile(handleOrId) {
      return profileById(handleOrId);
    },
    async getProfileBlurbs(profileId, tab: ProfileTab) {
      return check(await sb.rpc('get_profile_blurbs', { p_profile_id: profileId, p_tab: tab })) as BlurbCard[];
    },
    async search(query): Promise<SearchResults> {
      const q = query.trim();
      if (!q) return { blurbs: [], profiles: [], topics: [] };
      const [blurbs, profiles] = await Promise.all([
        sb.rpc('search_blurbs', { p_query: q }),
        sb.rpc('search_profiles', { p_query: q }),
      ]);
      const lower = q.toLowerCase();
      return {
        blurbs: (check(blurbs) as BlurbCard[]) ?? [],
        profiles: (check(profiles) as Profile[]) ?? [],
        topics: TOPICS.filter((t) => t.name.toLowerCase().includes(lower) || t.aliases.some((a) => a.includes(lower)))
          .map((t) => ({ slug: t.slug, name: t.name })),
      };
    },
    async getComments(blurbId) {
      return check(await sb.rpc('get_comments', { p_blurb_id: blurbId })) as Comment[];
    },
    async getNotifications() {
      return check(await sb.rpc('get_notifications', {})) as AppNotification[];
    },
    async markNotificationsRead() {
      check(await sb.rpc('mark_notifications_read'));
    },

    async setLike(blurbId, on) {
      const id = await requireUid();
      if (on) {
        const { error } = await sb.from('likes').insert({ user_id: id, blurb_id: blurbId });
        if (error && !error.message.includes('duplicate')) throw new Error(error.message);
      } else {
        check(await sb.from('likes').delete().eq('user_id', id).eq('blurb_id', blurbId));
      }
    },
    async setSave(blurbId, on) {
      const id = await requireUid();
      if (on) {
        const { error } = await sb.from('saves').insert({ user_id: id, blurb_id: blurbId });
        if (error && !error.message.includes('duplicate')) throw new Error(error.message);
      } else {
        check(await sb.from('saves').delete().eq('user_id', id).eq('blurb_id', blurbId));
      }
    },
    async setFollow(profileId, on, sourceBlurbId) {
      const id = await requireUid();
      if (on) {
        const { error } = await sb.from('follows').insert({ follower_id: id, followee_id: profileId, source_blurb_id: sourceBlurbId ?? null });
        if (error && !error.message.includes('duplicate')) throw new Error(error.message);
      } else {
        check(await sb.from('follows').delete().eq('follower_id', id).eq('followee_id', profileId));
      }
    },
    async addComment(blurbId, body) {
      const id = await requireUid();
      const row = check(await sb.from('comments').insert({ blurb_id: blurbId, author_id: id, body }).select('id, created_at').single()) as { id: string; created_at: string };
      const me = await profileById(id);
      return {
        id: row.id, blurb_id: blurbId, body, source: 'app', created_at: row.created_at,
        author: { id, handle: me?.handle ?? 'you', display_name: me?.display_name ?? 'You', avatar_url: me?.avatar_url ?? null, is_verified: !!me?.is_verified },
      };
    },
    async recordListen(ev: ListenEvent) {
      await sb.rpc('record_listen', {
        p_blurb_id: ev.blurb_id, p_listened_ms: Math.round(ev.listened_ms), p_completed: ev.completed,
        p_replay: ev.replay, p_source: ev.source,
      });
    },
    async recordRead(ev: ReadEvent) {
      await sb.rpc('record_read', {
        p_blurb_id: ev.blurb_id, p_read_ms: Math.round(ev.read_ms), p_completed: ev.completed, p_source: ev.source,
      });
    },
    async recordShare(blurbId, channel) {
      await sb.rpc('record_share', { p_blurb_id: blurbId, p_channel: channel });
    },
    async podVideo(blurbId) {
      const { data, error } = await sb.rpc('pod_video', { p_id: blurbId });
      const d = (error ? null : data) as { status?: string; url?: string } | null;
      if (d?.status === 'ready' && d.url) return { status: 'ready', url: d.url };
      if (d?.status === 'rendering') return { status: 'rendering' };
      return { status: 'unavailable' };
    },
    async publish(input: PublishInput) {
      const userId = await requireUid();
      // The id comes from the recorder and is reused on every retry, so uploads are idempotent:
      // the same object path is overwritten and a repeated create_blurb is treated as success.
      const id = input.id;
      const path = `${userId}/${id}.m4a`;
      const body = await readLocalFile(input.localUri);
      await withRetry(async () => {
        check(await sb.storage.from('uploads').upload(path, body, { contentType: 'audio/mp4', upsert: true }));
      });
      await withRetry(async () => {
        const { error } = await sb.rpc('create_blurb', {
          p_id: id, p_raw_path: path, p_duration_ms: Math.round(input.durationMs), p_caption: input.caption ?? null,
          p_topic: input.topic ?? null, p_is_anonymous: !!input.isAnonymous, p_parent_id: input.parentId ?? null,
          p_is_duet: !!input.isDuet, p_tags: cleanTags(input.tags),
        });
        if (error && !/duplicate key|already exists/i.test(error.message)) throw new ApiError(error.message, error.code);
      });
      const rows = check(await sb.rpc('get_blurb', { p_id: id })) as BlurbCard[];
      return rows[0]!;
    },
    async getAnonymousStatus() {
      const { data, error } = await sb.rpc('get_anonymous_status');
      if (error || !data || typeof data !== 'object') return null;
      return data as AnonStatus;
    },
    async deleteBlurb(id) {
      check(await sb.rpc('delete_blurb', { p_id: id }));
    },
    async report(target, targetId, reason, details) {
      await requireUid();
      return check(await sb.rpc('report_content', {
        p_target_type: target, p_target_id: targetId, p_reason: reason, p_details: details?.trim() || null,
      })) as ReportResult;
    },
    async blockUser(profileId) {
      check(await sb.rpc('block_user', { p_profile_id: profileId }));
    },
    async blockAnonymousAuthor(blurbId) {
      check(await sb.rpc('block_anonymous_author', { p_blurb_id: blurbId }));
    },
    async getBlocked() {
      return (check(await sb.rpc('get_blocked')) as BlockedEntry[]) ?? [];
    },
    async unblock(kind, id) {
      check(await sb.rpc('unblock', { p_kind: kind, p_id: id }));
    },
    async deleteComment(commentId) {
      // The comment's author or the pod's author; raises otherwise (a plain delete reported success on 0 rows).
      check(await sb.rpc('delete_comment', { p_id: commentId }));
    },
    async track(event, props = {}) {
      if (!(await uid())) return;
      await sb.rpc('track_event', { p_name: event, p_props: props });
    },
    async completeOnboarding(input) {
      // Returns the profile with ok: true, or { ok: false, code: 'underage', error } — the server
      // records an underage attempt instead of raising, so the block isn't rolled back.
      const res = check(await sb.rpc('complete_onboarding', {
        p_handle: input.handle, p_display_name: input.display_name, p_topics: input.topics, p_birthdate: input.birthdate,
      })) as (Profile & { ok?: boolean }) | { ok: false; code: string; error: string };
      if (res.ok === false && 'error' in res) throw new ApiError(res.error, res.code);
      return res as Profile;
    },
    async deleteAccount() {
      check(await sb.rpc('delete_my_account'));
      await sb.auth.signOut();
    },
    async exportData() {
      return check(await sb.rpc('export_my_data'));
    },
    async getSettings() {
      const s = (check(await sb.rpc('get_my_settings')) as Partial<ServerSettings> | null) ?? {};
      return { ...s, push: { ...DEFAULT_PUSH_PREFS, ...(s.push ?? {}) }, email: { ...DEFAULT_EMAIL_PREFS, ...(s.email ?? {}) } };
    },
    async updateSettings(patch) {
      const s = (check(await sb.rpc('update_my_settings', { p_patch: patch })) as Partial<ServerSettings> | null) ?? {};
      return { ...s, push: { ...DEFAULT_PUSH_PREFS, ...(s.push ?? {}) }, email: { ...DEFAULT_EMAIL_PREFS, ...(s.email ?? {}) } };
    },
    async sendTestPush() {
      return check(await sb.rpc('push_test')) as { app_devices: number; browsers: number };
    },
    async isWwtbMember() {
      const { data, error } = await sb.rpc('wwtb_me');
      if (error) return false;
      return !!(data as { allowed?: boolean } | null)?.allowed;
    },

    async claimDeviceCode(code) {
      return check(await sb.rpc('claim_device_link', { p_code: code })) as { ok: boolean; error?: string; device_label?: string };
    },
    async listDevices() {
      return check(await sb.rpc('list_my_devices')) as LinkedDevice[];
    },
    async revokeDevice(id) {
      check(await sb.rpc('revoke_device', { p_id: id }));
    },

    watchBlurb(id, cb) {
      const channel = sb
        .channel(`blurb:${id}`)
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'blurbs', filter: `id=eq.${id}` }, (payload) => {
          cb((payload.new as { status: BlurbCard['status'] }).status);
        })
        .subscribe();
      return () => {
        sb.removeChannel(channel);
      };
    },
    async registerPushToken(token, platform) {
      if (!(await uid())) return;
      await sb.rpc('register_push_token', { p_token: token, p_platform: platform });
    },
    async unregisterPushToken(token) {
      await sb.rpc('unregister_push_token', { p_token: token });
    },
  };
}

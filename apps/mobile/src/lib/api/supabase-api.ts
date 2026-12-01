import type { AppNotification, BlurbCard, Comment, FeedRequest, HandleCheck, ListenEvent, Profile, SearchResults } from '@poddn/core';
import { TOPICS } from '@poddn/core';
import type { SupabaseClient } from '@supabase/supabase-js';
import * as Crypto from 'expo-crypto';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import type { LinkedDevice, ProfilePatch, ProfileTab, PublishInput, ReportReason, PoddnApi } from './types';

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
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
    async signOut() {
      await sb.auth.signOut();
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
    async recordShare(blurbId, channel) {
      await sb.rpc('record_share', { p_blurb_id: blurbId, p_channel: channel });
    },
    async publish(input: PublishInput) {
      const userId = await requireUid();
      const id = Crypto.randomUUID();
      const path = `${userId}/${id}.m4a`;
      const body = await readLocalFile(input.localUri);
      check(await sb.storage.from('uploads').upload(path, body, { contentType: 'audio/mp4', upsert: false }));
      check(await sb.rpc('create_blurb', {
        p_id: id, p_raw_path: path, p_duration_ms: Math.round(input.durationMs), p_caption: input.caption ?? null,
        p_topic: input.topic ?? null, p_is_anonymous: !!input.isAnonymous, p_parent_id: input.parentId ?? null,
        p_is_duet: !!input.isDuet,
      }));
      const rows = check(await sb.rpc('get_blurb', { p_id: id })) as BlurbCard[];
      return rows[0]!;
    },
    async deleteBlurb(id) {
      check(await sb.rpc('delete_blurb', { p_id: id }));
    },
    async report(blurbId, reason: ReportReason) {
      const id = await requireUid();
      check(await sb.from('reports').insert({ reporter_id: id, blurb_id: blurbId, reason }));
    },
    async block(profileId) {
      const id = await requireUid();
      check(await sb.from('blocks').insert({ blocker_id: id, blocked_id: profileId }));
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
      const id = await uid();
      if (!id) return;
      await sb.from('push_tokens').upsert({ user_id: id, token, platform });
    },
  };
}

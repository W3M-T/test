'use client';
/**
 * Browser-side data access for the interactive listener. Uses the signed-in Supabase
 * session (cookies via @supabase/ssr) when configured, demo data otherwise.
 */
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BlurbCard, Comment, FeedRequest, ListenSource } from '@poddn/core';
import { demoBlurb, demoComments, demoFeed, demoReplies } from './demo-feed';
import { PENDING_COLUMNS, PENDING_STATUSES, visiblePending, type PendingPod } from './pending';
import { moveSessionToSharedDomain, sessionCookieDomain } from './session-domain';
import { publicBlurbs } from './visibility';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const clientIsDemo = !URL_ || !KEY;

let client: SupabaseClient | null = null;
export function browserSupabase(): SupabaseClient | null {
  if (clientIsDemo) return null;
  if (!client) {
    // One sign-in for poddn.com and wwtb.poddn.com (see session-domain.ts).
    const domain = typeof window === 'undefined' ? undefined : sessionCookieDomain(window.location.hostname);
    if (domain) moveSessionToSharedDomain(document, window.localStorage, domain, window.location.protocol === 'https:');
    client = createBrowserClient(URL_, KEY, domain ? { cookieOptions: { domain } } : undefined);
  }
  return client;
}

export async function fetchFeed(req: FeedRequest): Promise<BlurbCard[]> {
  const sb = browserSupabase();
  if (!sb) return demoFeed(req);
  const { data, error } = await sb.rpc('get_feed', {
    p_mode: req.mode,
    p_topic: req.topic ?? null,
    p_limit: req.limit ?? 10,
    p_exclude: req.exclude ?? [],
    p_before: req.before ?? null,
    ...(req.tag ? { p_tag: req.tag } : {}),
  });
  if (error) throw new Error(error.message);
  return publicBlurbs((data ?? []) as BlurbCard[]);
}

export type WriteResult = 'ok' | 'demo' | 'signin' | 'error';

async function currentUserId(sb: SupabaseClient): Promise<string | null> {
  const { data } = await sb.auth.getUser();
  return data.user?.id ?? null;
}

async function write(fn: (sb: SupabaseClient, uid: string) => PromiseLike<{ error: unknown }>): Promise<WriteResult> {
  const sb = browserSupabase();
  if (!sb) return 'demo';
  const uid = await currentUserId(sb);
  if (!uid) return 'signin';
  const { error } = await fn(sb, uid);
  // A duplicate insert (already liked, saved or following, e.g. from another tab) is the state we wanted.
  if (error && (error as { code?: string }).code === '23505') return 'ok';
  return error ? 'error' : 'ok';
}

/** Whether the signed-in viewer follows this profile (null: signed out, demo or unknown). */
export async function fetchFollowing(profileId: string): Promise<boolean | null> {
  const sb = browserSupabase();
  if (!sb) return null;
  const uid = await currentUserId(sb);
  if (!uid) return null;
  const { data, error } = await sb.from('follows').select('followee_id').match({ follower_id: uid, followee_id: profileId }).maybeSingle();
  if (error) return null;
  return !!data;
}

export const setLike = (blurbId: string, on: boolean) =>
  write((sb, uid) => (on ? sb.from('likes').insert({ user_id: uid, blurb_id: blurbId }) : sb.from('likes').delete().match({ user_id: uid, blurb_id: blurbId })));

export const setSave = (blurbId: string, on: boolean) =>
  write((sb, uid) => (on ? sb.from('saves').insert({ user_id: uid, blurb_id: blurbId }) : sb.from('saves').delete().match({ user_id: uid, blurb_id: blurbId })));

export const setFollow = (authorId: string, on: boolean, sourceBlurbId?: string) =>
  write((sb, uid) =>
    on
      ? sb.from('follows').insert({ follower_id: uid, followee_id: authorId, source_blurb_id: sourceBlurbId ?? null })
      : sb.from('follows').delete().match({ follower_id: uid, followee_id: authorId }));

function listenerKey(): string {
  try {
    let k = localStorage.getItem('poddn.listener');
    if (!k) {
      k = `web:${crypto.randomUUID()}`;
      localStorage.setItem('poddn.listener', k);
    }
    return k;
  } catch {
    return 'web:anon';
  }
}

export async function recordListen(blurbId: string, listenedMs: number, completed: boolean, source: ListenSource = 'web') {
  const sb = browserSupabase();
  if (!sb || listenedMs < 1000) return;
  await sb.rpc('record_listen', {
    p_blurb_id: blurbId,
    p_listened_ms: Math.round(listenedMs),
    p_completed: completed,
    p_replay: false,
    p_source: source,
    p_listener_key: listenerKey(),
  });
}

/**
 * A pod read with the sound off (captions only). Stored apart from listens and never counted as
 * one; see supabase/migrations/20261217000001_silent_reads.sql.
 */
export async function recordRead(blurbId: string, readMs: number, completed: boolean, source: ListenSource = 'web') {
  const sb = browserSupabase();
  if (!sb || readMs < 1000) return;
  await sb.rpc('record_read', {
    p_blurb_id: blurbId,
    p_read_ms: Math.round(readMs),
    p_completed: completed,
    p_source: source,
  });
}

export async function recordShare(blurbId: string, channel: string) {
  const sb = browserSupabase();
  if (!sb) return;
  await sb.rpc('record_share', { p_blurb_id: blurbId, p_channel: channel });
}

// ------------------------------------------------------------------ conversation (replies + comments)
/** Writes that need to say why they failed (the conversation panel shows the reason). */
export type Outcome<T> = { ok: true; data: T } | { ok: false; reason: 'demo' | 'signin' | 'error'; message: string };

const fail = (reason: 'demo' | 'signin' | 'error', message: string) => ({ ok: false as const, reason, message });

/** Voice replies to a pod, oldest first (live ones only; see fetchMyPendingReplies). */
export async function fetchReplies(podId: string, after?: string | null, limit = 30): Promise<BlurbCard[]> {
  const sb = browserSupabase();
  if (!sb) return demoReplies(podId).filter((b) => !after || b.created_at > after);
  const { data, error } = await sb.rpc('get_replies', { p_id: podId, p_limit: limit, p_after: after ?? null });
  if (error) throw new Error(error.message);
  return publicBlurbs((data ?? []) as BlurbCard[]);
}

/**
 * Comments on a pod, newest first. Unlike the server store this keeps your own hidden ones
 * (get_comments only returns hidden comments to their author), so you can see what happened.
 */
export async function fetchComments(podId: string, before?: string | null, limit = 50): Promise<Comment[]> {
  const sb = browserSupabase();
  if (!sb) return demoComments(podId).filter((c) => !before || c.created_at < before);
  const { data, error } = await sb.rpc('get_comments', { p_blurb_id: podId, p_limit: limit, p_before: before ?? null });
  if (error) throw new Error(error.message);
  return (data ?? []) as Comment[];
}

/** One pod as its card (your own pods too, whatever their status). */
export async function fetchPod(id: string): Promise<BlurbCard | null> {
  const sb = browserSupabase();
  if (!sb) return demoBlurb(id);
  const { data, error } = await sb.rpc('get_blurb', { p_id: id });
  if (error) throw new Error(error.message);
  return ((data ?? []) as BlurbCard[])[0] ?? null;
}

/** Your own replies to this pod that aren't live yet. get_replies only returns live ones. */
export async function fetchMyPendingReplies(podId: string): Promise<PendingPod[]> {
  const sb = browserSupabase();
  if (!sb) return [];
  const uid = await currentUserId(sb);
  if (!uid) return [];
  const { data, error } = await sb.from('blurbs').select(PENDING_COLUMNS)
    .eq('parent_id', podId).eq('author_id', uid).in('status', [...PENDING_STATUSES])
    .order('created_at', { ascending: false }).limit(10);
  if (error) return [];
  return visiblePending((data ?? []) as PendingPod[]);
}

/** Where one of your pods is at (RLS: you can read your own rows whatever their status). */
export interface PodStatus { status: PendingPod['status'] | 'ready'; processing_error: string | null }
export async function fetchPodStatus(id: string): Promise<PodStatus | null> {
  const sb = browserSupabase();
  if (!sb) return null;
  const { data } = await sb.from('blurbs').select('status, processing_error').eq('id', id).maybeSingle();
  return (data as PodStatus | null) ?? null;
}

export async function addComment(podId: string, body: string): Promise<Outcome<Comment>> {
  const sb = browserSupabase();
  if (!sb) return fail('demo', 'This is a demo deployment, so comments are switched off.');
  const uid = await currentUserId(sb);
  if (!uid) return fail('signin', 'Log in to post your comment.');
  // Clients may only write source 'app' (RLS); 'web' is reserved for server-side writers.
  const { data, error } = await sb.from('comments')
    .insert({ author_id: uid, blurb_id: podId, body, source: 'app' })
    .select('id, blurb_id, body, source, created_at, hidden_at')
    .single();
  if (error || !data) return fail('error', error?.message ?? 'That didn’t send.');
  const { data: me } = await sb.from('profiles').select('id, handle, display_name, avatar_url, is_verified').eq('id', uid).maybeSingle();
  const row = data as { id: string; blurb_id: string; body: string; source: Comment['source']; created_at: string; hidden_at: string | null };
  return {
    ok: true,
    data: {
      id: row.id, blurb_id: row.blurb_id, body: row.body, source: row.source, created_at: row.created_at, hidden: !!row.hidden_at,
      author: (me as Comment['author'] | null) ?? { id: uid, handle: '', display_name: '', avatar_url: null, is_verified: false },
    },
  };
}

/**
 * Delete a comment: yours, or any on your own pod. Through delete_comment(): pod owners can't
 * read other people's comment rows (RLS), so a plain delete would quietly match nothing.
 */
export async function deleteComment(id: string): Promise<Outcome<null>> {
  const sb = browserSupabase();
  if (!sb) return fail('demo', 'This is a demo deployment.');
  const uid = await currentUserId(sb);
  if (!uid) return fail('signin', 'Log in first.');
  const { error } = await sb.rpc('delete_comment', { p_id: id });
  if (error) return fail('error', /can.t delete/i.test(error.message) ? 'You can’t delete that comment.' : 'That comment couldn’t be deleted. Try again.');
  return { ok: true, data: null };
}

/** Whether moderation has hidden one of your comments (checked shortly after you post). */
export async function commentHidden(id: string): Promise<boolean | null> {
  const sb = browserSupabase();
  if (!sb) return null;
  const { data } = await sb.from('comments').select('hidden_at').eq('id', id).maybeSingle();
  return data ? !!(data as { hidden_at: string | null }).hidden_at : null;
}

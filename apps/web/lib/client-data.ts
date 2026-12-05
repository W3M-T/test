'use client';
/**
 * Browser-side data access for the interactive listener. Uses the signed-in Supabase
 * session (cookies via @supabase/ssr) when configured, demo data otherwise.
 */
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { BlurbCard, FeedRequest, ListenSource } from '@poddn/core';
import { demoFeed } from './demo-feed';
import { publicBlurbs } from './visibility';

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
export const clientIsDemo = !URL_ || !KEY;

let client: SupabaseClient | null = null;
export function browserSupabase(): SupabaseClient | null {
  if (clientIsDemo) return null;
  client ??= createBrowserClient(URL_, KEY);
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
  return error ? 'error' : 'ok';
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

export async function recordShare(blurbId: string, channel: string) {
  const sb = browserSupabase();
  if (!sb) return;
  await sb.rpc('record_share', { p_blurb_id: blurbId, p_channel: channel });
}

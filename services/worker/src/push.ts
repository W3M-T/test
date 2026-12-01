/**
 * Optional push sender (PUSH_ENABLED=true). Batches are claimed with claim_push_batch()
 * (FOR UPDATE SKIP LOCKED, marks pushed_at), so any number of replicas can run this without
 * double-sending (B11). The RPC only returns notifications the user wants (push prefs) and has a
 * device for; everything else is marked pushed so the backlog never grows.
 */
import { BRAND } from '@poddn/core';
import { errorMessage, type Logger, silentLogger } from './log';
import type { Db } from './supabase';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export type PushType = 'follow' | 'like' | 'reply' | 'duet' | 'comment' | 'mention' | 'moderation';

export interface PushItem {
  notification_id: string;
  user_id: string;
  type: PushType;
  message: string | null;
  actor_name: string | null;
  blurb_id: string | null;
  blurb_title: string | null;
  tokens: string[] | null;
}

export interface PushMessage {
  to: string;
  title: string;
  body?: string;
  sound: 'default';
  data: Record<string, string | null>;
}

export function pushCopy(n: Pick<PushItem, 'type' | 'actor_name' | 'blurb_title' | 'message'>): { title: string; body?: string } {
  if (n.type === 'moderation') return { title: BRAND.name, body: n.message ?? 'There’s an update about your account.' };
  const who = n.actor_name || 'Someone';
  const title = {
    follow: `${who} followed you`,
    like: `${who} liked your blurb`,
    reply: `${who} replied with their voice`,
    duet: `${who} added their take`,
    comment: `${who} commented on your blurb`,
    mention: `${who} mentioned you`,
  }[n.type];
  const t = n.blurb_title?.trim();
  return t ? { title, body: `“${t}”` } : { title };
}

export function buildMessages(items: PushItem[]): PushMessage[] {
  const messages: PushMessage[] = [];
  for (const n of items) {
    const copy = pushCopy(n);
    for (const to of n.tokens ?? []) {
      messages.push({ to, ...copy, sound: 'default', data: { type: n.type, blurb_id: n.blurb_id, notification_id: n.notification_id } });
    }
  }
  return messages;
}

export function startPushSender(db: Db, opts: { intervalMs: number; accessToken: string | null; log?: Logger; fetchImpl?: typeof fetch }) {
  const log = opts.log ?? silentLogger;
  const doFetch = opts.fetchImpl ?? fetch;
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  let running: Promise<void> | null = null;

  const sendBatch = async () => {
    const { data, error } = await db.rpc('claim_push_batch', { p_limit: 200 });
    if (error) throw new Error(error.message);
    const items = (data ?? []) as PushItem[];
    const messages = buildMessages(items);
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const res = await doFetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(opts.accessToken ? { authorization: `Bearer ${opts.accessToken}` } : {}),
        },
        body: JSON.stringify(chunk),
      });
      if (!res.ok) {
        // Already claimed: these won't be retried. Log loudly instead of looping.
        log.error('expo push failed', { status: res.status, messages: chunk.length });
        continue;
      }
      const body = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
      const dead = (body.data ?? [])
        .map((d, j) => (d.status === 'error' && d.details?.error === 'DeviceNotRegistered' ? chunk[j]!.to : null))
        .filter((t): t is string => !!t);
      if (dead.length) await db.from('push_tokens').delete().in('token', dead);
    }
    if (items.length) log.info('push batch sent', { notifications: items.length, messages: messages.length });
  };

  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(() => {
      running = sendBatch()
        .catch((err) => log.warn('push batch failed', { error: errorMessage(err) }))
        .finally(() => {
          running = null;
          schedule();
        });
    }, opts.intervalMs);
  };
  schedule();
  return {
    sendBatch,
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await running;
    },
  };
}

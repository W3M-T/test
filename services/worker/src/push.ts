/**
 * Push sender (PUSH_ENABLED=true): the phone app (Expo push) and browsers on poddn.com (Web Push,
 * when the worker has the VAPID key pair). Batches are claimed with claim_push_batch()
 * (FOR UPDATE SKIP LOCKED, marks pushed_at), so any number of replicas can run this without
 * double-sending (B11). The RPC only returns notifications the user wants (push prefs) and has a
 * device for; everything else is marked pushed so the backlog never grows. Test pushes from
 * Settings come in the same batch, with type 'test'.
 */
import { BRAND } from '@poddn/core';
import { errorMessage, type Logger, silentLogger } from './log';
import type { Db } from './supabase';
import type { PushMessage as WebPushMessage, PushOutcome, PushSender as WebPushSender } from './wwtb/notify';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export type PushType = 'follow' | 'like' | 'reply' | 'duet' | 'comment' | 'mention' | 'moderation' | 'test';

export interface WebPushDevice {
  id: number;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushItem {
  notification_id: string | null;
  user_id: string;
  type: PushType;
  message: string | null;
  actor_name: string | null;
  actor_handle?: string | null;
  blurb_id: string | null;
  blurb_title: string | null;
  tokens: string[] | null;
  web?: WebPushDevice[] | null;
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
  if (n.type === 'test') return { title: 'Notifications are on', body: 'This is how replies, comments and new followers will reach you.' };
  const who = n.actor_name || 'Someone';
  const title = {
    follow: `${who} followed you`,
    like: `${who} liked your pod`,
    reply: `${who} replied with their voice`,
    duet: `${who} added their take`,
    comment: `${who} commented on your pod`,
    mention: `${who} mentioned you`,
  }[n.type];
  const t = n.blurb_title?.trim();
  return t ? { title, body: `“${t}”` } : { title };
}

/** Where a notification leads on the website (and in a browser notification). */
export function webPath(n: Pick<PushItem, 'type' | 'blurb_id' | 'actor_handle'>): string {
  if (n.type === 'test') return '/settings';
  if (n.blurb_id) return `/b/${n.blurb_id}`;
  if (n.type === 'follow' && n.actor_handle) return `/u/${n.actor_handle}`;
  return n.type === 'moderation' ? '/settings' : '/listen';
}

export function buildMessages(items: PushItem[]): PushMessage[] {
  const messages: PushMessage[] = [];
  for (const n of items) {
    const copy = pushCopy(n);
    const data: Record<string, string | null> = { type: n.type, blurb_id: n.blurb_id, notification_id: n.notification_id };
    if (n.type === 'follow' && n.actor_handle) data.handle = n.actor_handle;
    if (n.type === 'test') data.url = '/settings/notifications';
    for (const to of n.tokens ?? []) {
      messages.push({ to, ...copy, sound: 'default', data });
    }
  }
  return messages;
}

/** One browser notification per device, with its tag (a newer one with the same tag replaces it). */
export function buildWebMessages(items: PushItem[]): { device: WebPushDevice; message: WebPushMessage }[] {
  const out: { device: WebPushDevice; message: WebPushMessage }[] = [];
  for (const n of items) {
    const copy = pushCopy(n);
    const message: WebPushMessage = {
      title: copy.title,
      body: copy.body ?? '',
      url: webPath(n),
      tag: n.type === 'test' ? 'poddn-test' : `poddn-${n.notification_id}`,
    };
    for (const device of n.web ?? []) out.push({ device, message });
  }
  return out;
}

export function startPushSender(db: Db, opts: { intervalMs: number; accessToken: string | null; web?: WebPushSender | null; log?: Logger; fetchImpl?: typeof fetch }) {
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
    const web = await sendWeb(items);
    if (items.length) log.info('push batch sent', { notifications: items.length, messages: messages.length, browsers: web });
  };

  /** Browser pushes, a few at a time; returns how many were delivered. */
  const sendWeb = async (items: PushItem[]): Promise<number> => {
    const webMessages = buildWebMessages(items);
    if (!webMessages.length) return 0;
    if (!opts.web) {
      log.warn('browser push skipped: no VAPID keys', { messages: webMessages.length });
      return 0;
    }
    const sender = opts.web;
    const results: Record<PushOutcome, number[]> = { ok: [], gone: [], failed: [] };
    for (let i = 0; i < webMessages.length; i += 10) {
      const chunk = webMessages.slice(i, i + 10);
      const outcomes = await Promise.all(chunk.map(({ device, message }) => sender.send(device, message).catch((): PushOutcome => 'failed')));
      outcomes.forEach((o, j) => results[o].push(chunk[j]!.device.id));
    }
    const { error } = await db.rpc('web_push_result', { p_ok: results.ok, p_gone: results.gone, p_failed: results.failed });
    if (error) log.warn('browser push results not saved', { error: error.message });
    if (results.failed.length) log.warn('some browser pushes failed', { failed: results.failed.length });
    return results.ok.length;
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

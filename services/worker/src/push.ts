/**
 * Optional push sender (PUSH_ENABLED=true): turns new notifications into Expo pushes.
 * Every notification is marked pushed_at, whether or not the user has a device token,
 * so the backlog never grows.
 */
import { errorMessage, type Logger, silentLogger } from './log';
import type { Db } from './supabase';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

interface NotificationRow {
  id: string;
  user_id: string;
  type: 'follow' | 'like' | 'reply' | 'duet' | 'comment' | 'mention';
  blurb_id: string | null;
  actor: { display_name: string | null; handle: string } | null;
  blurb: { title: string | null } | null;
}

export interface PushMessage {
  to: string;
  title: string;
  body?: string;
  sound: 'default';
  data: Record<string, string | null>;
}

export function pushCopy(n: Pick<NotificationRow, 'type' | 'actor' | 'blurb'>): { title: string; body?: string } {
  const who = n.actor?.display_name || (n.actor?.handle ? `@${n.actor.handle}` : 'Someone');
  const title = {
    follow: `${who} followed you`,
    like: `${who} liked your blurb`,
    reply: `${who} replied with their voice`,
    duet: `${who} added their take`,
    comment: `${who} commented on your blurb`,
    mention: `${who} mentioned you`,
  }[n.type];
  const t = n.blurb?.title?.trim();
  return t ? { title, body: `“${t}”` } : { title };
}

export function startPushSender(db: Db, opts: { intervalMs: number; accessToken: string | null; log?: Logger }) {
  const log = opts.log ?? silentLogger;
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  let running: Promise<void> | null = null;

  const sendBatch = async () => {
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    const { data, error } = await db
      .from('notifications')
      .select('id, user_id, type, blurb_id, actor:profiles!notifications_actor_id_fkey(display_name, handle), blurb:blurbs(title)')
      .is('pushed_at', null)
      .gte('created_at', since)
      .order('created_at', { ascending: true })
      .limit(100);
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as unknown as NotificationRow[];
    if (!rows.length) return;

    const userIds = [...new Set(rows.map((r) => r.user_id))];
    const { data: tokens, error: tokErr } = await db.from('push_tokens').select('user_id, token').in('user_id', userIds);
    if (tokErr) throw new Error(tokErr.message);
    const byUser = new Map<string, string[]>();
    for (const t of tokens ?? []) byUser.set(t.user_id, [...(byUser.get(t.user_id) ?? []), t.token]);

    const messages: PushMessage[] = [];
    for (const r of rows) {
      const copy = pushCopy(r);
      for (const to of byUser.get(r.user_id) ?? []) {
        messages.push({ to, ...copy, sound: 'default', data: { type: r.type, blurb_id: r.blurb_id, notification_id: r.id } });
      }
    }
    for (let i = 0; i < messages.length; i += 100) {
      const chunk = messages.slice(i, i + 100);
      const res = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          ...(opts.accessToken ? { authorization: `Bearer ${opts.accessToken}` } : {}),
        },
        body: JSON.stringify(chunk),
      });
      if (!res.ok) throw new Error(`expo push ${res.status}`);
      const body = (await res.json()) as { data?: { status: string; details?: { error?: string } }[] };
      const dead = (body.data ?? [])
        .map((d, j) => (d.status === 'error' && d.details?.error === 'DeviceNotRegistered' ? chunk[j]!.to : null))
        .filter((t): t is string => !!t);
      if (dead.length) await db.from('push_tokens').delete().in('token', dead);
    }
    const { error: markErr } = await db.from('notifications').update({ pushed_at: new Date().toISOString() }).in('id', rows.map((r) => r.id));
    if (markErr) throw new Error(markErr.message);
    log.info('push batch sent', { notifications: rows.length, messages: messages.length });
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
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await running;
    },
  };
}

/**
 * WWTB notification jobs, queued by the database (see 20261210000001_wwtb_delete_notify.sql).
 *
 * 'wwtb_notify': a push for a new chat message or board update (or a test from Settings), to
 *   browsers and to team members' phones with the Poddn app. The database picks the devices from each person's settings and leaves out the author and anyone
 *   with the chat open. Devices the push service says are gone are removed.
 * 'wwtb_email_chat': the missed-chat digest for one person, 15 minutes after a message they
 *   haven't read, at most once every 3 hours.
 * 'wwtb_email_board': a new board is open, or the week was closed.
 *
 * Without VAPID keys (push) or a Resend key (email) the jobs finish without sending: settings still
 * work, and nothing piles up.
 */
import type { Logger } from '../log';
import { silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';
import {
  type AppSender, type AppTarget, type BoardEmailInput, boardEmails, type ChatDigestInput, chatDigestEmail, type Mailer, type PushMessage, type PushSender, type PushTarget,
} from '../wwtb/notify';

export interface WwtbNotifyDeps {
  store: Pick<BlurbStore, 'rpc'>;
  /** Browsers (Web Push). Null without VAPID keys. */
  sender: PushSender | null;
  /** Team members' phones with the Poddn app (Expo push). Null when push is off for the worker. */
  apps?: AppSender | null;
  log?: Logger;
}

interface NotifyInput extends PushMessage {
  subs?: PushTarget[];
  apps?: AppTarget[];
}

export async function wwtbNotifyJob(job: JobRow, deps: WwtbNotifyDeps): Promise<{ ok: number; gone: number; failed: number } | 'stale' | 'off'> {
  const log = deps.log ?? silentLogger;
  const input = await deps.store.rpc<NotifyInput | null>('wwtb_worker_notify_input', { p_payload: job.payload ?? {} });
  const subs = input?.subs ?? [];
  const apps = input?.apps ?? [];
  if (!input || (!subs.length && !apps.length)) return 'stale';
  // "/" is the chat now (WWTB's home); board news opens the board.
  if (input.url === '/') input.url = '/board';
  const sendWeb = subs.length > 0 && !!deps.sender;
  const sendApps = apps.length > 0 && !!deps.apps;
  if (!sendWeb && !sendApps) {
    log.info('wwtb push skipped: no sender for these devices', { job: job.id, browsers: subs.length, phones: apps.length });
    return 'off';
  }
  const result = { ok: 0, gone: 0, failed: 0 };

  if (sendWeb) {
    const sender = deps.sender!;
    const outcomes = await Promise.all(subs.map(async (s) => [s.id, await sender.send(s, input)] as const));
    const ids = (o: string) => outcomes.filter(([, r]) => r === o).map(([id]) => id);
    result.ok += ids('ok').length;
    result.gone += ids('gone').length;
    result.failed += ids('failed').length;
    await deps.store.rpc('wwtb_worker_push_result', { p_ok: ids('ok'), p_gone: ids('gone'), p_failed: ids('failed') });
  }

  if (sendApps) {
    const r = await deps.apps!.send(apps, input);
    result.ok += r.ok;
    result.gone += r.gone.length;
    result.failed += r.failed;
    if (r.gone.length) await deps.store.rpc('wwtb_worker_app_push_gone', { p_tokens: r.gone });
  }

  if (result.failed) log.warn('wwtb push: some devices failed', { job: job.id, ...result });
  return result;
}

export interface WwtbEmailDeps {
  store: Pick<BlurbStore, 'rpc'>;
  mailer: Mailer | null;
  /** https://wwtb.poddn.com */
  site: string;
  log?: Logger;
}

export async function wwtbEmailChatJob(job: JobRow, deps: WwtbEmailDeps): Promise<'sent' | 'stale' | 'off'> {
  const member = Number((job.payload as { member_id?: unknown } | null)?.member_id);
  if (!Number.isInteger(member)) throw new Error('wwtb_email_chat job without member_id');
  if (!deps.mailer) {
    (deps.log ?? silentLogger).info('wwtb email skipped: RESEND_API_KEY not set', { job: job.id });
    return 'off';
  }
  const input = await deps.store.rpc<ChatDigestInput | null>('wwtb_worker_email_chat_input', { p_member: member });
  if (!input || !input.messages?.length) return 'stale';
  await deps.mailer.send([chatDigestEmail(input, deps.site)]);
  await deps.store.rpc('wwtb_worker_email_chat_done', { p_member: member, p_last_id: input.last_id });
  return 'sent';
}

export async function wwtbEmailBoardJob(job: JobRow, deps: WwtbEmailDeps): Promise<number | 'stale' | 'off'> {
  const payload = (job.payload ?? {}) as { message_id?: unknown; kind?: unknown };
  const messageId = Number(payload.message_id);
  const kind = typeof payload.kind === 'string' ? payload.kind : '';
  if (!Number.isInteger(messageId) || !kind) throw new Error('wwtb_email_board job without message_id/kind');
  if (!deps.mailer) {
    (deps.log ?? silentLogger).info('wwtb email skipped: RESEND_API_KEY not set', { job: job.id });
    return 'off';
  }
  const input = await deps.store.rpc<BoardEmailInput | null>('wwtb_worker_email_board_input', { p_message: messageId, p_kind: kind });
  if (!input || !input.recipients?.length) return 'stale';
  const emails = boardEmails(input, deps.site);
  await deps.mailer.send(emails);
  return emails.length;
}

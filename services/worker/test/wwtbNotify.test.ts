// WWTB notifications in the worker: web push (known push services only, gone devices removed,
// encrypted payloads a real browser key can decrypt) and email (digest and board, via Resend).
import { createECDH, randomBytes } from 'node:crypto';
import webpush from 'web-push';
import { describe, expect, it } from 'vitest';
import { wwtbEmailBoardJob, wwtbEmailChatJob, wwtbNotifyJob } from '../src/jobs/wwtbNotify';
import type { JobRow } from '../src/supabase';
import {
  appMessages, boardEmails, chatDigestEmail, checkRelay, createExpoAppSender, createRelayMailer, createResendMailer, relayToken, createWebPushSender, isPushEndpoint, type OutgoingEmail, type PushOutcome, type PushSender, pushPayload,
} from '../src/wwtb/notify';

function job(type: string, payload: Record<string, unknown>): JobRow {
  return { id: 7, type, blurb_id: null, payload, status: 'running', attempts: 1, max_attempts: 3 };
}

function store(answers: Record<string, unknown>) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  return {
    calls,
    async rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
      calls.push({ name, args });
      return (name in answers ? answers[name] : null) as T;
    },
  };
}

const SUB = (id: number, endpoint: string) => ({ id, endpoint, p256dh: 'k', auth: 'a', unread: 3 });

describe('push endpoints', () => {
  it('accepts the browsers’ push services only', () => {
    expect(isPushEndpoint('https://fcm.googleapis.com/fcm/send/abc')).toBe(true);
    expect(isPushEndpoint('https://web.push.apple.com/QGabc')).toBe(true);
    expect(isPushEndpoint('https://updates.push.services.mozilla.com/wpush/v2/x')).toBe(true);
    expect(isPushEndpoint('https://wns2-by3p.notify.windows.com/w/?token=x')).toBe(true);
    expect(isPushEndpoint('http://fcm.googleapis.com/fcm/send/abc')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com.evil.com/x')).toBe(false);
    expect(isPushEndpoint('https://fcm.googleapis.com:8443/x')).toBe(false);
    expect(isPushEndpoint('https://user@fcm.googleapis.com/x')).toBe(false);
    expect(isPushEndpoint('https://169.254.169.254/latest')).toBe(false);
    expect(isPushEndpoint('not a url')).toBe(false);
  });

  it('keeps payloads small', () => {
    const p = JSON.parse(pushPayload(SUB(1, 'https://fcm.googleapis.com/x'), { title: 't'.repeat(500), body: 'b'.repeat(5000), url: '/chat', tag: 'wwtb-chat' }));
    expect(p.title).toHaveLength(120);
    expect(p.body).toHaveLength(400);
    expect(p.unread).toBe(3);
  });
});

describe('web push sender', () => {
  const vapid = { ...webpush.generateVAPIDKeys(), subject: 'https://wwtb.poddn.com' };

  it('encrypts for the device with VAPID, and reads gone subscriptions', async () => {
    // A real browser-style key pair, so the library really encrypts.
    const ecdh = createECDH('prime256v1');
    ecdh.generateKeys();
    const p256dh = ecdh.getPublicKey().toString('base64url');
    const auth = randomBytes(16).toString('base64url');
    const seen: { endpoint: string; opts: Record<string, unknown> }[] = [];
    const fake = (async (sub: { endpoint: string }, payload: string, opts: Record<string, unknown>) => {
      // generateRequestDetails does the real encryption + VAPID signing.
      const details = webpush.generateRequestDetails(sub as never, payload, opts as never);
      expect(details.headers.Authorization).toMatch(/^vapid t=.+, k=/);
      expect(details.headers['Content-Encoding']).toBe('aes128gcm');
      expect(Buffer.isBuffer(details.body)).toBe(true);
      seen.push({ endpoint: sub.endpoint, opts });
      if (sub.endpoint.endsWith('/gone')) throw Object.assign(new Error('gone'), { statusCode: 410 });
      if (sub.endpoint.endsWith('/down')) throw Object.assign(new Error('down'), { statusCode: 503 });
      return { statusCode: 201, body: '', headers: {} };
    }) as unknown as typeof webpush.sendNotification;
    const sender = createWebPushSender(vapid, fake);
    const msg = { title: 'Fay', body: 'hi', url: '/chat', tag: 'wwtb-chat' };
    expect(await sender.send({ id: 1, endpoint: 'https://fcm.googleapis.com/fcm/send/ok', p256dh, auth }, msg)).toBe('ok');
    expect(await sender.send({ id: 2, endpoint: 'https://fcm.googleapis.com/fcm/send/gone', p256dh, auth }, msg)).toBe('gone');
    expect(await sender.send({ id: 3, endpoint: 'https://fcm.googleapis.com/fcm/send/down', p256dh, auth }, msg)).toBe('failed');
    expect(await sender.send({ id: 4, endpoint: 'https://evil.example.com/x', p256dh, auth }, msg)).toBe('gone');
    expect(seen).toHaveLength(3);
    expect(seen[0]!.opts).toMatchObject({ urgency: 'high', TTL: 6 * 3600 });
  });
});

describe('wwtb_notify job', () => {
  const input = {
    title: 'Fay', body: 'Anyone seen it?', url: '/chat', tag: 'wwtb-chat',
    subs: [SUB(1, 'https://fcm.googleapis.com/a'), SUB(2, 'https://fcm.googleapis.com/b'), SUB(3, 'https://fcm.googleapis.com/c')],
  };
  const sender = (r: Record<number, PushOutcome>): PushSender & { sent: number[] } => {
    const sent: number[] = [];
    return { sent, async send(t) { sent.push(t.id); return r[t.id] ?? 'ok'; } };
  };

  it('sends to every device and reports back', async () => {
    const s = store({ wwtb_worker_notify_input: input });
    const out = sender({ 2: 'gone', 3: 'failed' });
    expect(await wwtbNotifyJob(job('wwtb_notify', { message_id: 5 }), { store: s, sender: out })).toEqual({ ok: 1, gone: 1, failed: 1 });
    expect(s.calls[0]).toEqual({ name: 'wwtb_worker_notify_input', args: { p_payload: { message_id: 5 } } });
    expect(s.calls[1]).toEqual({ name: 'wwtb_worker_push_result', args: { p_ok: [1], p_gone: [2], p_failed: [3] } });
    expect(out.sent.sort()).toEqual([1, 2, 3]);
  });

  it('nothing to send, or no keys: finishes quietly', async () => {
    expect(await wwtbNotifyJob(job('wwtb_notify', { message_id: 5 }), { store: store({}), sender: sender({}) })).toBe('stale');
    const s = store({ wwtb_worker_notify_input: input });
    expect(await wwtbNotifyJob(job('wwtb_notify', { message_id: 5 }), { store: s, sender: null })).toBe('off');
    expect(s.calls).toHaveLength(1);
  });
});

describe('emails', () => {
  const digest = {
    email: 'eve@example.com', name: 'Eve', count: 10, last_id: 99,
    messages: [{ from: 'Fay', body: 'Look <here> & there', at: '2026-12-08T10:00:00Z' }, { from: 'Dee', body: 'Line one\nline two', at: '2026-12-08T10:01:00Z' }],
  };

  it('digest: subject, escaped html, links to the chat and settings', () => {
    const e = chatDigestEmail(digest, 'https://wwtb.poddn.com');
    expect(e.to).toBe('eve@example.com');
    expect(e.subject).toBe('10 new messages in the WWTB chat');
    expect(e.html).toContain('Look &lt;here&gt; &amp; there');
    expect(e.html).not.toContain('<here>');
    expect(e.html).toContain('Line one<br>line two');
    expect(e.html).toContain('https://wwtb.poddn.com/chat');
    expect(e.html).toContain('https://wwtb.poddn.com/settings');
    expect(e.text).toContain('Fay: Look <here> & there');
    expect(e.text).toContain('plus 8 more');
    expect(chatDigestEmail({ ...digest, count: 1, messages: [digest.messages[0]!] }, 'https://wwtb.poddn.com').subject).toBe('Fay wrote in the WWTB chat');
  });

  it('board: one email per person', () => {
    const emails = boardEmails({ subject: 'WWTB: a new board is open', body: 'A new board is open for the show on Thu.', url: '/',
      recipients: [{ email: 'a@x.com', name: 'A' }, { email: 'b@x.com', name: 'B' }] }, 'https://wwtb.poddn.com');
    expect(emails.map((e) => e.to)).toEqual(['a@x.com', 'b@x.com']);
    expect(emails[0]!.html).toContain('Open the board');
    expect(emails[0]!.text).toContain('https://wwtb.poddn.com/board\n');
    const closed = boardEmails({ subject: 'x', body: 'y', url: '/rundown', recipients: [{ email: 'a@x.com', name: 'A' }] }, 'https://wwtb.poddn.com');
    expect(closed[0]!.text).toContain('https://wwtb.poddn.com/rundown');
  });

  it('resend: batch call with the from address and an unsubscribe link', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ data: [] }), { status: 200 });
    }) as unknown as typeof fetch;
    const m = createResendMailer('re_test', 'WWTB <wwtb@poddn.com>', 'https://wwtb.poddn.com/settings', fetchImpl);
    await m.send([{ to: 'a@x.com', subject: 's', text: 't', html: 'h' }]);
    expect(calls[0]!.url).toBe('https://api.resend.com/emails/batch');
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body[0]).toMatchObject({ from: 'WWTB <wwtb@poddn.com>', to: ['a@x.com'], headers: { 'List-Unsubscribe': '<https://wwtb.poddn.com/settings>' } });
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer re_test');
    const bad = createResendMailer('re_test', 'x', 'y', (async () => new Response(JSON.stringify({ message: 'domain not verified' }), { status: 403 })) as unknown as typeof fetch);
    await expect(bad.send([{ to: 'a@x.com', subject: 's', text: 't', html: 'h' }])).rejects.toThrow('resend 403: domain not verified');
  });

  it('relay mailer: posts to the web app with the shared-key token (no Resend key on the worker)', async () => {
    // Pinned on both sides: apps/web/test/wwtb-settings.test.ts expects the same token for 'svc'.
    expect(relayToken('svc')).toBe('16509d79c87efe4612b7b7f7ef7e8c2a8f2b4c5c455e0d9afbef7fb9ad39dfec');
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ sent: 1 }), { status: 200 });
    }) as unknown as typeof fetch;
    const m = createRelayMailer('https://www.poddn.com/api/wwtb/email', relayToken('svc'), fetchImpl);
    await m.send([{ to: 'a@x.com', subject: 's', text: 't', html: 'h' }]);
    expect(calls[0]!.url).toBe('https://www.poddn.com/api/wwtb/email');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${relayToken('svc')}`);
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ emails: [{ to: 'a@x.com', subject: 's', text: 't', html: 'h' }] });
    const many = Array.from({ length: 150 }, (_, i) => ({ to: `p${i}@x.com`, subject: 's', text: 't', html: 'h' }));
    await m.send(many);
    expect(calls.slice(1).map((c) => JSON.parse(String(c.init.body)).emails.length)).toEqual([100, 50]);
    const bad = createRelayMailer('u', 't', (async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })) as unknown as typeof fetch);
    await expect(bad.send([{ to: 'a@x.com', subject: 's', text: 't', html: 'h' }])).rejects.toThrow('email relay 401: unauthorized');
  });

  it('relay boot check: an empty batch tells whether the token is accepted', async () => {
    const answer = (status: number) => (async (_u: string, init: RequestInit) => {
      expect(JSON.parse(String(init.body))).toEqual({ emails: [] });
      return new Response('{}', { status });
    }) as unknown as typeof fetch;
    expect(await checkRelay('u', 't', answer(400))).toBe('ok');
    expect(await checkRelay('u', 't', answer(401))).toBe('unauthorized');
    expect(await checkRelay('u', 't', answer(503))).toBe('unconfigured');
    expect(await checkRelay('u', 't', answer(404))).toBe('http 404');
    expect(await checkRelay('u', 't', (async () => { throw new Error('offline'); }) as unknown as typeof fetch)).toBe('offline');
  });

  it('digest job: sends, then records what it covered', async () => {
    const sent: OutgoingEmail[] = [];
    const s = store({ wwtb_worker_email_chat_input: digest });
    const mailer = { async send(e: OutgoingEmail[]) { sent.push(...e); } };
    expect(await wwtbEmailChatJob(job('wwtb_email_chat', { member_id: 4 }), { store: s, mailer, site: 'https://wwtb.poddn.com' })).toBe('sent');
    expect(sent).toHaveLength(1);
    expect(s.calls[1]).toEqual({ name: 'wwtb_worker_email_chat_done', args: { p_member: 4, p_last_id: 99 } });
  });

  it('digest job: a failed send is retried, not recorded', async () => {
    const s = store({ wwtb_worker_email_chat_input: digest });
    const mailer = { async send() { throw new Error('resend 500'); } };
    await expect(wwtbEmailChatJob(job('wwtb_email_chat', { member_id: 4 }), { store: s, mailer, site: 'https://wwtb.poddn.com' })).rejects.toThrow('resend 500');
    expect(s.calls.map((c) => c.name)).toEqual(['wwtb_worker_email_chat_input']);
  });

  it('board job and no-key paths', async () => {
    const sent: OutgoingEmail[] = [];
    const mailer = { async send(e: OutgoingEmail[]) { sent.push(...e); } };
    const s = store({ wwtb_worker_email_board_input: { subject: 'WWTB: a new board is open', body: 'b', url: '/', recipients: [{ email: 'a@x.com', name: 'A' }] } });
    expect(await wwtbEmailBoardJob(job('wwtb_email_board', { message_id: 3, kind: 'week_opened' }), { store: s, mailer, site: 'https://wwtb.poddn.com' })).toBe(1);
    expect(s.calls[0]!.args).toEqual({ p_message: 3, p_kind: 'week_opened' });
    expect(await wwtbEmailBoardJob(job('wwtb_email_board', { message_id: 3, kind: 'week_opened' }), { store: store({}), mailer, site: 'x' })).toBe('stale');
    expect(await wwtbEmailBoardJob(job('wwtb_email_board', { message_id: 3, kind: 'week_opened' }), { store: s, mailer: null, site: 'x' })).toBe('off');
    expect(await wwtbEmailChatJob(job('wwtb_email_chat', { member_id: 4 }), { store: s, mailer: null, site: 'x' })).toBe('off');
    await expect(wwtbEmailChatJob(job('wwtb_email_chat', {}), { store: s, mailer, site: 'x' })).rejects.toThrow('member_id');
  });
});

describe('wwtb_notify to the Poddn app', () => {
  const input = {
    title: 'Fay', body: 'Anyone seen it?', url: '/chat', tag: 'wwtb-chat',
    subs: [],
    apps: [{ member_id: 2, tokens: ['ExponentPushToken[aaa]', 'ExponentPushToken[bbb]', 'not-a-token'], unread: 4 }, { member_id: 3, tokens: ['ExponentPushToken[ccc]'] }],
  };

  it('builds one notification per phone, opening the WWTB page in the app', () => {
    const m = appMessages(input.apps, input);
    expect(m.map((x) => x.to)).toEqual(['ExponentPushToken[aaa]', 'ExponentPushToken[bbb]', 'ExponentPushToken[ccc]']);
    expect(m[0]).toMatchObject({ title: 'Fay', body: 'Anyone seen it?', sound: 'default', priority: 'high', data: { wwtb: '/chat', tag: 'wwtb-chat' } });
    expect(appMessages(input.apps, { ...input, tag: 'wwtb-board-9', url: '/' })[0]).toMatchObject({ priority: 'default', data: { wwtb: '/' } });
  });

  it('posts to Expo, and drops phones that are gone', async () => {
    const posted: { url: string; body: unknown[]; auth: string | null }[] = [];
    const fakeFetch = (async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      posted.push({ url, body, auth: (init.headers as Record<string, string>).authorization ?? null });
      return new Response(JSON.stringify({ data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }, { status: 'error', details: { error: 'MessageRateExceeded' } }] }));
    }) as unknown as typeof fetch;
    const s = store({ wwtb_worker_notify_input: input });
    const out = await wwtbNotifyJob(job('wwtb_notify', { message_id: 5 }), { store: s, sender: null, apps: createExpoAppSender('tok', fakeFetch) });
    expect(out).toEqual({ ok: 1, gone: 1, failed: 1 });
    expect(posted[0]!.url).toBe('https://exp.host/--/api/v2/push/send');
    expect(posted[0]!.auth).toBe('Bearer tok');
    expect(posted[0]!.body).toHaveLength(3);
    expect(s.calls.map((c) => c.name)).toEqual(['wwtb_worker_notify_input', 'wwtb_worker_app_push_gone']);
    expect(s.calls[1]!.args).toEqual({ p_tokens: ['ExponentPushToken[bbb]'] });
  });

  it('browsers and phones together; phones only when app push is off for the worker', async () => {
    const both = { ...input, subs: [SUB(1, 'https://fcm.googleapis.com/a')] };
    const web: PushSender = { async send() { return 'ok'; } };
    const apps = { async send() { return { ok: 3, failed: 0, gone: [] }; } };
    expect(await wwtbNotifyJob(job('wwtb_notify', { message_id: 5 }), { store: store({ wwtb_worker_notify_input: both }), sender: web, apps })).toEqual({ ok: 4, gone: 0, failed: 0 });
    expect(await wwtbNotifyJob(job('wwtb_notify', { message_id: 5 }), { store: store({ wwtb_worker_notify_input: input }), sender: web, apps: null })).toBe('off');
  });
});

describe('chat is WWTB home', () => {
  it('board news opens the board, not the chat', async () => {
    const seen: string[] = [];
    const s = store({ wwtb_worker_notify_input: { title: 'WWTB board', body: 'A topic was added', url: '/', tag: 'wwtb-board-4', subs: [SUB(1, 'https://fcm.googleapis.com/a')] } });
    await wwtbNotifyJob(job('wwtb_notify', { message_id: 4 }), { store: s, sender: { async send(_t, m) { seen.push(m.url); return 'ok'; } } });
    expect(seen).toEqual(['/board']);
  });
});

import { describe, expect, it } from 'vitest';
import { digestEmail, digestSubject, startEmailDigests, unsubscribeToken, type Digest, type PoddnEmail } from '../src/email/digest';
import { buildMessages, buildWebMessages, pushCopy, startPushSender, webPath, type PushItem } from '../src/push';
import type { PushMessage, PushOutcome, PushTarget } from '../src/wwtb/notify';
import { fakeSupabase } from './helpers';

const device = (id: number) => ({ id, endpoint: `https://fcm.googleapis.com/fcm/send/dev${id}xxxx`, p256dh: 'k', auth: 'a' });

describe('browser push', () => {
  const items: PushItem[] = [
    { notification_id: 'n1', user_id: 'u1', type: 'comment', message: null, actor_name: 'Maya', actor_handle: 'maya',
      blurb_id: 'b1', blurb_title: 'Bedtime wars', tokens: ['ExponentPushToken[a]'], web: [device(1), device(2)] },
    { notification_id: 'n2', user_id: 'u2', type: 'follow', message: null, actor_name: 'Sam', actor_handle: 'sam',
      blurb_id: null, blurb_title: null, tokens: null, web: [device(3)] },
    { notification_id: null, user_id: 'u3', type: 'test', message: null, actor_name: null, actor_handle: null,
      blurb_id: null, blurb_title: null, tokens: ['ExponentPushToken[t]'], web: null },
  ];

  it('opens the pod, the follower or Settings', () => {
    expect(webPath(items[0]!)).toBe('/b/b1');
    expect(webPath(items[1]!)).toBe('/u/sam');
    expect(webPath(items[2]!)).toBe('/settings');
    expect(webPath({ type: 'moderation', blurb_id: null, actor_handle: null })).toBe('/settings');
  });

  it('builds one browser message per device, with a tag per notification', () => {
    const web = buildWebMessages(items);
    expect(web.map((w) => w.device.id)).toEqual([1, 2, 3]);
    expect(web[0]!.message).toEqual({ title: 'Maya commented on your pod', body: '“Bedtime wars”', url: '/b/b1', tag: 'poddn-n1' });
    expect(web[2]!.message.tag).toBe('poddn-n2');
  });

  it('tells the phone app where follows and tests lead', () => {
    const msgs = buildMessages(items);
    expect(msgs).toHaveLength(2);
    expect(msgs[1]!.data).toMatchObject({ type: 'test', url: '/settings/notifications' });
    expect(buildMessages([{ ...items[1]!, tokens: ['x'] }])[0]!.data).toMatchObject({ handle: 'sam' });
    expect(pushCopy(items[2]!).title).toBe('Notifications are on');
  });

  it('record prompts from Alexa open the recorder (a reply when there is a pod), never the pod itself', () => {
    const fresh: PushItem = { notification_id: null, user_id: 'u4', type: 'record', message: 'alexa', actor_name: null, actor_handle: null,
      blurb_id: null, blurb_title: null, reply_to: null, tokens: ['ExponentPushToken[r]'], web: [device(4)] };
    const reply: PushItem = { ...fresh, actor_name: 'Maya', actor_handle: 'maya', blurb_title: 'Bedtime wars', reply_to: 'b9' };
    const [m1, m2] = buildMessages([fresh, reply]);
    expect(m1!.data).toMatchObject({ type: 'record', url: '/record', blurb_id: null });
    expect(m2!.data).toMatchObject({ type: 'record', url: '/record?replyTo=b9', blurb_id: null });
    expect(pushCopy(fresh)).toEqual({ title: 'Record your pod', body: 'You asked Alexa. Tap to open the recorder.' });
    expect(pushCopy(reply)).toEqual({ title: 'Reply to Maya', body: '“Bedtime wars” · You asked Alexa. Tap to record your reply.' });
    expect(pushCopy({ ...reply, actor_name: null })).toMatchObject({ title: 'Reply to this pod' });
    expect(webPath(fresh)).toBe('/record');
    expect(webPath(reply)).toBe('/b/b9');
    expect(buildWebMessages([fresh])[0]!.message.tag).toBe('poddn-record');
  });

  it('sends to browsers and reports delivered, gone and failed devices', async () => {
    const fake = fakeSupabase({ rpc: { claim_push_batch: () => items, web_push_result: () => null } });
    const outcomes: Record<number, PushOutcome> = { 1: 'ok', 2: 'gone', 3: 'failed' };
    const sent: { target: PushTarget; message: PushMessage }[] = [];
    const web = { send: async (target: PushTarget, message: PushMessage) => (sent.push({ target, message }), outcomes[target.id]!) };
    const fetchImpl = (async () => new Response(JSON.stringify({ data: [{ status: 'ok' }, { status: 'ok' }] }), { status: 200 })) as unknown as typeof fetch;
    const push = startPushSender(fake.db, { intervalMs: 60_000, accessToken: null, web, fetchImpl });
    await push.sendBatch();
    await push.stop();
    expect(sent).toHaveLength(3);
    expect(fake.rpcCalls.find((c) => c.name === 'web_push_result')?.args).toEqual({ p_ok: [1], p_gone: [2], p_failed: [3] });
  });

  it('skips browsers (and says so) without VAPID keys', async () => {
    const fake = fakeSupabase({ rpc: { claim_push_batch: () => items.slice(1, 2) } });
    const push = startPushSender(fake.db, { intervalMs: 60_000, accessToken: null, web: null });
    await push.sendBatch();
    await push.stop();
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(['claim_push_batch']);
  });
});

describe('email digests', () => {
  const digest: Digest = {
    user_id: 'u-1', email: 'ann@example.com', handle: 'ann', name: 'Ann', count: 3,
    items: [
      { type: 'comment', message: null, created_at: '2026-12-08T10:00:00Z', actor_name: 'Maya', actor_handle: 'maya', blurb_id: 'b1', blurb_title: 'Bedtime <wars>' },
      { type: 'follow', message: null, created_at: '2026-12-08T09:00:00Z', actor_name: 'Sam', actor_handle: 'sam', blurb_id: null, blurb_title: null },
    ],
  };

  it('leads with the newest thing', () => {
    expect(digestSubject(digest)).toBe('Maya commented on your pod, and 2 more');
    expect(digestSubject({ count: 1, items: digest.items.slice(1) })).toBe('Sam followed you');
    expect(digestSubject({ count: 1, items: [{ ...digest.items[0]!, type: 'moderation', message: 'Your pod was removed.' }] }))
      .toBe('An update about your Poddn account');
  });

  it('links each item, escapes what people wrote and carries the unsubscribe link', () => {
    const e = digestEmail(digest, 'https://www.poddn.com', 'https://www.poddn.com/api/email/unsubscribe?u=u-1&t=abc');
    expect(e.to).toBe('ann@example.com');
    expect(e.html).toContain('https://www.poddn.com/b/b1');
    expect(e.html).toContain('https://www.poddn.com/u/sam');
    expect(e.html).toContain('“Bedtime &lt;wars&gt;”');
    expect(e.html).not.toContain('<wars>');
    expect(e.html).toContain('And 1 more in your inbox.');
    expect(e.text).toContain('Stop these emails: https://www.poddn.com/api/email/unsubscribe?u=u-1&t=abc');
    expect(e.unsubscribe).toBe('https://www.poddn.com/api/email/unsubscribe?u=u-1&t=abc');
  });

  it('signs unsubscribe links per account', () => {
    expect(unsubscribeToken('key', 'u-1')).toMatch(/^[0-9a-f]{32}$/);
    expect(unsubscribeToken('key', 'u-1')).not.toBe(unsubscribeToken('key', 'u-2'));
    expect(unsubscribeToken('key', 'u-1')).not.toBe(unsubscribeToken('other', 'u-1'));
  });

  it('claims, builds and sends; waits while the relay isn’t ready', async () => {
    const fake = fakeSupabase({ rpc: { claim_email_digests: () => [digest] } });
    const sent: PoddnEmail[] = [];
    let ready = false;
    const d = startEmailDigests(fake.db, {
      mailer: { send: async (emails) => void sent.push(...emails) },
      site: 'https://www.poddn.com', serviceRoleKey: 'key', intervalMs: 60_000, ready: async () => ready,
    });
    expect(await d.sendDue()).toBe(0);
    expect(fake.rpcCalls).toHaveLength(0);
    ready = true;
    expect(await d.sendDue()).toBe(1);
    await d.stop();
    expect(fake.rpcCalls[0]).toMatchObject({ name: 'claim_email_digests', args: { p_limit: 50 } });
    expect(sent[0]!.unsubscribe).toBe(`https://www.poddn.com/api/email/unsubscribe?u=u-1&t=${unsubscribeToken('key', 'u-1')}`);
  });
});

// Poddn notifications everywhere: the email relay, one-click unsubscribe links and email settings.
// The database side is in supabase/tests/zz_notify_everywhere_test.sql; building and sending the
// digests in services/worker/test/notifyEverywhere.test.ts.
import { createHmac } from 'node:crypto';
import { DEFAULT_EMAIL_PREFS } from '@poddn/core';
import { describe, expect, it } from 'vitest';
import { handlePoddnRelay, parsePoddnRelayBody, poddnRelayToken, type PoddnRelayDeps } from '@/lib/email/relay';
import { unsubscribe, unsubscribeToken, validUnsubscribe } from '@/lib/email/unsubscribe';
import { relayToken } from '@/lib/wwtb/email-relay';
import { applyPatch, DEFAULT_MY_SETTINGS, normalizeSettings } from '@/lib/settings';

const KEY = 'service-key';
const TOKEN = poddnRelayToken(KEY);
const USER = '6f1c2d3e-4b5a-4c6d-8e7f-0a1b2c3d4e5f';
const PREFIX = 'https://www.poddn.com/api/email/unsubscribe?';
const unsub = `${PREFIX}u=${USER}&t=${unsubscribeToken(KEY, USER)}`;
const one = { to: 'ann@example.com', subject: 'Maya commented on your pod', html: '<p>hi</p>', text: 'hi', unsubscribe: unsub };

function deps(over: Partial<PoddnRelayDeps> = {}) {
  const sent: { url: string; init: RequestInit }[] = [];
  const d: PoddnRelayDeps = {
    token: TOKEN, resendApiKey: 're_site', from: 'Poddn <hello@poddn.com>', replyTo: 'support@poddn.com', unsubscribePrefix: PREFIX,
    fetch: (async (url: string, init: RequestInit) => {
      sent.push({ url, init });
      return new Response('{}', { status: 200 });
    }) as unknown as typeof fetch,
    ...over,
  };
  return { d, sent };
}

const req = (body: unknown, token: string | null = TOKEN) =>
  new Request('https://www.poddn.com/api/email/relay', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });

describe('Poddn email relay', () => {
  it('matches the worker’s token, and isn’t the WWTB one', () => {
    expect(TOKEN).toBe(createHmac('sha256', KEY).update('poddn-email-relay-v1').digest('hex'));
    expect(TOKEN).not.toBe(relayToken(KEY));
  });

  it('sends with the fixed sender, reply-to and one-click unsubscribe headers', async () => {
    const { d, sent } = deps();
    const res = await handlePoddnRelay(req({ emails: [one], from: 'evil@x.com' }), d);
    expect(res.status).toBe(200);
    const batch = JSON.parse(String(sent[0]!.init.body));
    expect(batch[0]).toEqual({
      from: 'Poddn <hello@poddn.com>', to: ['ann@example.com'], reply_to: 'support@poddn.com', subject: one.subject, html: one.html, text: one.text,
      headers: { 'List-Unsubscribe': `<${unsub}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
    });
  });

  it('refuses the WWTB token, a wrong one, and when unconfigured', async () => {
    for (const t of [null, 'nope', relayToken(KEY)]) {
      const { d, sent } = deps();
      expect((await handlePoddnRelay(req({ emails: [one] }, t), d)).status).toBe(401);
      expect(sent).toHaveLength(0);
    }
    expect((await handlePoddnRelay(req({ emails: [one] }), deps({ resendApiKey: '' }).d)).status).toBe(503);
  });

  it('says ok to the worker’s empty boot check without sending', async () => {
    const { d, sent } = deps();
    expect((await handlePoddnRelay(req({ emails: [] }), d)).status).toBe(400);
    expect(sent).toHaveLength(0);
  });

  it('only takes this site’s unsubscribe links', () => {
    expect(parsePoddnRelayBody({ emails: [{ ...one, unsubscribe: 'https://evil.example.com/x' }] }, PREFIX)).toBe('bad unsubscribe link');
    expect(parsePoddnRelayBody({ emails: [{ ...one, unsubscribe: undefined }] }, PREFIX)).toBe('bad unsubscribe link');
    expect(parsePoddnRelayBody({ emails: [{ ...one, subject: 'a\nBcc: x' }] }, PREFIX)).toBe('bad subject');
    expect(parsePoddnRelayBody({ emails: [one] }, PREFIX)).toEqual([one]);
  });
});

describe('unsubscribe links', () => {
  it('accepts only links we signed, for that account', () => {
    const t = unsubscribeToken(KEY, USER);
    expect(validUnsubscribe(KEY, USER, t)).toBe(true);
    expect(validUnsubscribe(KEY, USER.toUpperCase(), t)).toBe(true);
    expect(validUnsubscribe(KEY, '00000000-0000-4000-8000-000000000000', t)).toBe(false);
    expect(validUnsubscribe('other', USER, t)).toBe(false);
    expect(validUnsubscribe(KEY, USER, null)).toBe(false);
    expect(validUnsubscribe('', USER, t)).toBe(false);
    expect(validUnsubscribe(KEY, 'not-a-uuid', t)).toBe(false);
  });

  it('turns emails off with the service key', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const f = (async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response('true', { status: 200 }))) as unknown as typeof fetch;
    expect(await unsubscribe(USER, { url: 'https://db.example', serviceRoleKey: KEY }, f)).toBe(true);
    expect(calls[0]!.url).toBe('https://db.example/rest/v1/rpc/email_unsubscribe');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual({ p_user: USER });
  });
});

describe('email settings', () => {
  it('defaults and cleans email choices like push ones', () => {
    expect(DEFAULT_MY_SETTINGS.email).toEqual(DEFAULT_EMAIL_PREFS);
    const s = normalizeSettings({ email: { likes: true, follows: 'no', spam: true } });
    expect(s.email).toEqual({ ...DEFAULT_EMAIL_PREFS, likes: true });
    const next = applyPatch(s, { email: { replies: false } });
    expect(next.email).toEqual({ ...DEFAULT_EMAIL_PREFS, likes: true, replies: false });
    expect(next.push).toEqual(s.push);
  });
});

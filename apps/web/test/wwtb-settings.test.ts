// WWTB "Delete for me" and Settings (home screen, push, email): the browser-side helpers, the
// manifest and service worker routes, and the CSP/proxy rules they need. Who gets what is tested
// in supabase/tests/zz_wwtb_y_notify_test.sql; sending in the worker tests.
import { describe, expect, it, vi } from 'vitest';
import { deletedText, withoutHidden } from '@/lib/wwtb/chat';
import { handleRelay, parseRelayBody, relayToken, type RelayDeps } from '@/lib/wwtb/email-relay';
import { wwtbCsp, wwtbRewritePath } from '@/lib/wwtb/host';
import { base64UrlToBytes, browserOf, deviceLabel, installSteps, platformOf, WWTB_VAPID_PUBLIC_KEY } from '@/lib/wwtb/pwa';
import { serviceWorkerSource } from '@/lib/wwtb/sw-source';
import type { ChatMessage } from '@/lib/wwtb/types';

let host = 'wwtb.poddn.com';
vi.mock('next/headers', () => ({ headers: async () => new Headers({ host }) }));

const UA = {
  iphoneSafari: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  ipadDesktop: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0',
  firefox: 'Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0',
};

describe('delete, the WhatsApp way', () => {
  const m = (over: Partial<ChatMessage>) => ({ member_id: 1, deleted_by_admin: false, ...over });
  it('says who deleted it', () => {
    expect(deletedText(m({}), 1)).toBe('You deleted this message');
    expect(deletedText(m({}), 2)).toBe('This message was deleted');
    expect(deletedText(m({}), null)).toBe('This message was deleted');
    expect(deletedText(m({ deleted_by_admin: true }), 1)).toBe('This message was deleted by the admin');
  });
  it('"Delete for me" drops messages from the list', () => {
    const list = [{ id: 1 }, { id: 2 }, { id: 3 }] as ChatMessage[];
    expect(withoutHidden(list, new Set([2])).map((x) => x.id)).toEqual([1, 3]);
    expect(withoutHidden(list, new Set())).toBe(list);
    expect(withoutHidden(list, new Set([9]))).toBe(list);
  });
});

describe('devices', () => {
  it('names the browser and device', () => {
    expect(deviceLabel(UA.iphoneSafari)).toBe('Safari on iPhone');
    expect(deviceLabel(UA.iphoneChrome)).toBe('Chrome on iPhone');
    expect(deviceLabel(UA.ipadDesktop, 5)).toBe('Safari on iPad');
    expect(deviceLabel(UA.android)).toBe('Chrome on Android');
    expect(deviceLabel(UA.macChrome)).toBe('Chrome on Mac');
    expect(deviceLabel(UA.winEdge)).toBe('Edge on Windows');
    expect(deviceLabel(UA.firefox)).toBe('Firefox on Linux');
  });
  it('explains how to add to the home screen', () => {
    expect(installSteps(platformOf(UA.iphoneSafari), browserOf(UA.iphoneSafari))).toMatch(/Share.*Add to Home Screen/);
    expect(installSteps(platformOf(UA.android), browserOf(UA.android))).toMatch(/Install app/);
    expect(installSteps(platformOf(UA.macChrome), browserOf(UA.macChrome))).toMatch(/install icon/);
    expect(installSteps(platformOf(UA.ipadDesktop), browserOf(UA.ipadDesktop))).toMatch(/Add to Dock/);
    expect(installSteps(platformOf(UA.ipadDesktop, 5), browserOf(UA.ipadDesktop))).toMatch(/Add to Home Screen/);
  });
  it('the public VAPID key is a P-256 point', () => {
    const k = base64UrlToBytes(WWTB_VAPID_PUBLIC_KEY);
    expect(k.length).toBe(65);
    expect(k[0]).toBe(4);
  });
});

describe('home screen and service worker', () => {
  it('manifest follows the host', async () => {
    const { GET } = await import('@/app/wwtb/manifest.webmanifest/route');
    host = 'wwtb.poddn.com';
    let res = await GET();
    expect(res.headers.get('content-type')).toMatch(/application\/manifest\+json/);
    let m = await res.json();
    expect(m).toMatchObject({ short_name: 'WWTB', start_url: '/', scope: '/', display: 'standalone' });
    expect(m.icons.map((i: { src: string }) => i.src)).toEqual(['/icons/192.png', '/icons/512.png', '/icons/maskable-512.png']);
    host = 'localhost:3000';
    res = await GET();
    m = await res.json();
    expect(m.start_url).toBe('/wwtb/');
    expect(m.icons[0].src).toBe('/wwtb/icons/192.png');
  });

  it('service worker: valid JavaScript, shows pushes, opens the right page', async () => {
    host = 'wwtb.poddn.com';
    const { GET } = await import('@/app/wwtb/sw.js/route');
    const res = await GET();
    expect(res.headers.get('content-type')).toMatch(/javascript/);
    const src = await res.text();
    expect(() => new Function(src)).not.toThrow();
    expect(src).toContain('const BASE = "";');
    expect(serviceWorkerSource('/wwtb')).toContain('const BASE = "/wwtb";');

    // Run it against a fake worker scope.
    const handlers: Record<string, (e: unknown) => void> = {};
    const shown: { title: string; opts: Record<string, unknown> }[] = [];
    const opened: string[] = [];
    let waited: Promise<unknown> = Promise.resolve();
    const self = {
      location: { origin: 'https://wwtb.poddn.com' },
      navigator: { setAppBadge: vi.fn(async () => {}), clearAppBadge: vi.fn(async () => {}) },
      addEventListener: (t: string, f: (e: unknown) => void) => { handlers[t] = f; },
      skipWaiting: () => {},
      clients: { claim: async () => {}, matchAll: async () => [], openWindow: async (u: string) => { opened.push(u); } },
      registration: { showNotification: async (title: string, opts: Record<string, unknown>) => { shown.push({ title, opts }); } },
    };
    new Function('self', src)(self);
    handlers.push!({ data: { json: () => ({ title: 'Fay', body: 'hi', url: '/chat', tag: 'wwtb-chat', unread: 4 }) }, waitUntil: (p: Promise<unknown>) => { waited = p; } });
    await waited;
    expect(shown[0]).toMatchObject({ title: 'Fay', opts: { body: 'hi', tag: 'wwtb-chat', icon: '/icons/192.png', data: { url: 'https://wwtb.poddn.com/chat' } } });
    expect(self.navigator.setAppBadge).toHaveBeenCalledWith(4);
    handlers.notificationclick!({ notification: { close: () => {}, data: shown[0]!.opts.data }, waitUntil: (p: Promise<unknown>) => { waited = p; } });
    await waited;
    expect(opened).toEqual(['https://wwtb.poddn.com/chat']);
    // A push with a strange url stays on WWTB.
    handlers.push!({ data: { json: () => ({ url: 'https://evil.example/' }) }, waitUntil: (p: Promise<unknown>) => { waited = p; } });
    await waited;
    expect(shown[1]!.opts.data).toEqual({ url: 'https://wwtb.poddn.com/' });
    for (const url of ['//evil.example/x', '/\\evil.example/x']) {
      handlers.push!({ data: { json: () => ({ url }) }, waitUntil: (p: Promise<unknown>) => { waited = p; } });
      await waited;
      expect((shown.at(-1)!.opts.data as { url: string }).url).toBe('https://wwtb.poddn.com/');
    }
  });

  it('the proxy sends /sw.js, the manifest and icons to WWTB; the CSP allows the worker', () => {
    expect(wwtbRewritePath('/sw.js')).toBe('/wwtb/sw.js');
    expect(wwtbRewritePath('/manifest.webmanifest')).toBe('/wwtb/manifest.webmanifest');
    expect(wwtbRewritePath('/icons/192.png')).toBe('/wwtb/icons/192.png');
    expect(wwtbRewritePath('/settings')).toBe('/wwtb/settings');
    const csp = wwtbCsp('abc', 'https://x.supabase.co');
    expect(csp).toContain("worker-src 'self'");
    expect(csp).toContain("manifest-src 'self'");
  });
});

describe('email relay (the worker sends WWTB email with the site\'s Resend key)', () => {
  const TOKEN = relayToken('svc');
  const one = { to: 'fay@example.com', subject: 'New board', html: '<p>hi</p>', text: 'hi' };
  function deps(over: Partial<RelayDeps> = {}) {
    const sent: { url: string; init: RequestInit }[] = [];
    const d: RelayDeps = {
      token: TOKEN, resendApiKey: 're_site', from: 'WWTB <wwtb@poddn.com>', settingsUrl: 'https://wwtb.poddn.com/settings',
      fetch: (async (url: string, init: RequestInit) => { sent.push({ url, init }); return new Response('{"data":[]}', { status: 200 }); }) as unknown as typeof fetch,
      ...over,
    };
    return { d, sent };
  }
  const req = (body: unknown, token: string | null = TOKEN) => new Request('https://www.poddn.com/api/wwtb/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

  it('the token matches the worker\'s', () => {
    // Pinned on both sides: services/worker/test/wwtbNotify.test.ts expects the same value.
    expect(TOKEN).toBe('16509d79c87efe4612b7b7f7ef7e8c2a8f2b4c5c455e0d9afbef7fb9ad39dfec');
    expect(relayToken('')).toBe('');
  });

  it('sends a batch with the fixed sender and unsubscribe link', async () => {
    const { d, sent } = deps();
    const res = await handleRelay(req({ emails: [one, { ...one, to: 'dee@example.com' }], from: 'evil@x.com' }), d);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ sent: 2 });
    expect(sent[0]!.url).toBe('https://api.resend.com/emails/batch');
    expect((sent[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer re_site');
    const batch = JSON.parse(String(sent[0]!.init.body));
    expect(batch).toHaveLength(2);
    expect(batch[0]).toEqual({ from: 'WWTB <wwtb@poddn.com>', to: ['fay@example.com'], subject: 'New board', html: '<p>hi</p>', text: 'hi', headers: { 'List-Unsubscribe': '<https://wwtb.poddn.com/settings>' } });
  });

  it('refuses without the right token, and when unconfigured', async () => {
    for (const t of [null, 'nope', TOKEN.slice(1), relayToken('other')]) {
      const { d, sent } = deps();
      expect((await handleRelay(req({ emails: [one] }, t), d)).status).toBe(401);
      expect(sent).toHaveLength(0);
    }
    expect((await handleRelay(req({ emails: [one] }), deps({ token: '' }).d)).status).toBe(503);
    expect((await handleRelay(req({ emails: [one] }), deps({ resendApiKey: '' }).d)).status).toBe(503);
  });

  it('checks the emails', async () => {
    expect(parseRelayBody({ emails: [] })).toMatch(/non-empty/);
    expect(parseRelayBody({ emails: Array(101).fill(one) })).toMatch(/at most 100/);
    expect(parseRelayBody({ emails: [{ ...one, to: 'a@b.com, c@d.com' }] })).toBe('bad recipient');
    expect(parseRelayBody({ emails: [{ ...one, to: 'Fay <fay@example.com>' }] })).toBe('bad recipient');
    expect(parseRelayBody({ emails: [{ ...one, subject: 'a\r\nBcc: x@y.com' }] })).toBe('bad subject');
    expect(parseRelayBody({ emails: [{ ...one, html: 5 }] })).toBe('bad html');
    expect(parseRelayBody({ emails: [one] })).toEqual([one]);
    const { d } = deps();
    expect((await handleRelay(req('{nope'), d)).status).toBe(400);
    expect((await handleRelay(req({ emails: [{ ...one, to: 'x' }] }), d)).status).toBe(400);
  });

  it('passes on a Resend failure', async () => {
    const { d } = deps({ fetch: (async () => new Response('{"message":"domain not verified"}', { status: 403 })) as unknown as typeof fetch });
    const res = await handleRelay(req({ emails: [one] }), d);
    expect(res.status).toBe(502);
    expect((await res.json()).error).toBe('resend 403: domain not verified');
  });
});

describe('quick tab switches', () => {
  it('knows which tab a path is under, on either host', async () => {
    const { tabOf } = await import('@/lib/wwtb/tabs');
    // The chat is home; the board has its own path.
    expect(tabOf('/', '')).toBe('chat');
    expect(tabOf('/board', '')).toBe('board');
    expect(tabOf('/new', '')).toBe('board');
    expect(tabOf('/edit/4', '')).toBe('board');
    expect(tabOf('/chat', '')).toBe('chat');
    expect(tabOf('/past/2026-12-07', '')).toBe('past');
    expect(tabOf('/wwtb', '/wwtb')).toBe('chat');
    expect(tabOf('/wwtb/board', '/wwtb')).toBe('board');
    expect(tabOf('/wwtb/settings', '/wwtb')).toBe('settings');
    expect(tabOf('/elsewhere', '')).toBeNull();
  });

  it('remembers each screen per account', async () => {
    const { cachedValue, clearWwtbCache, rememberValue } = await import('@/lib/wwtb/cache');
    const { cacheKey } = await import('@/components/wwtb/context');
    const jo = { memberId: 1, name: 'Jonathan', hue: 1, isAdmin: false, email: 'jo@example.com' };
    const dee = { ...jo, memberId: 2, email: 'dee@example.com' };
    rememberValue(cacheKey(jo, 'board'), { week: 1 });
    expect(cachedValue(cacheKey(jo, 'board'))).toEqual({ week: 1 });
    expect(cachedValue(cacheKey(dee, 'board'))).toBeUndefined();
    clearWwtbCache();
    expect(cachedValue(cacheKey(jo, 'board'))).toBeUndefined();
  });
});

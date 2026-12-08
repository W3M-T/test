// WWTB "Delete for me" and Settings (home screen, push, email): the browser-side helpers, the
// manifest and service worker routes, and the CSP/proxy rules they need. Who gets what is tested
// in supabase/tests/zz_wwtb_y_notify_test.sql; sending in the worker tests.
import { describe, expect, it, vi } from 'vitest';
import { deletedText, withoutHidden } from '@/lib/wwtb/chat';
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

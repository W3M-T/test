'use client';
/**
 * Browser notifications on poddn.com: the site's service worker (public/sw.js) subscribes with the
 * same public VAPID key WWTB uses, and the worker signs pushes with the matching private key. Each
 * browser is turned on separately in Settings; on iPhone and iPad that works only once Poddn is on
 * the Home Screen (Safari's rule for web notifications).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { base64UrlToBytes, deviceLabel, isStandalone, platformOf, pushSupported, WWTB_VAPID_PUBLIC_KEY } from '@/lib/wwtb/pwa';

/** One key pair for Poddn and WWTB (different sites, so their subscriptions never mix). */
export const VAPID_PUBLIC_KEY = WWTB_VAPID_PUBLIC_KEY;

export type BrowserPushState =
  | 'loading'
  /** iPhone/iPad in the browser: add to the Home Screen first. */
  | 'install-first'
  | 'unsupported'
  | 'blocked'
  | 'off'
  | 'on';

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return (await navigator.serviceWorker.getRegistration('/')) ?? (await navigator.serviceWorker.register('/sw.js', { scope: '/' }));
  } catch {
    return null;
  }
}

/** Where this browser stands. If it has a subscription, it's re-saved for this account. */
export async function browserPushState(sb: SupabaseClient): Promise<BrowserPushState> {
  if (!pushSupported()) {
    const ios = platformOf(navigator.userAgent, navigator.maxTouchPoints) === 'ios';
    return ios && !isStandalone() ? 'install-first' : 'unsupported';
  }
  if (Notification.permission === 'denied') return 'blocked';
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (!sub || Notification.permission !== 'granted') return 'off';
  await save(sb, sub).catch(() => {});
  return 'on';
}

async function save(sb: SupabaseClient, sub: PushSubscription) {
  const json = sub.toJSON();
  if (!json.keys?.p256dh || !json.keys.auth) throw new Error('This browser gave an unusable push key.');
  const { error } = await sb.rpc('web_push_subscribe', {
    p_endpoint: sub.endpoint, p_p256dh: json.keys.p256dh, p_auth: json.keys.auth,
    p_label: deviceLabel(navigator.userAgent, navigator.maxTouchPoints),
  });
  if (error) throw new Error(error.message);
}

export async function turnOnBrowserPush(sb: SupabaseClient): Promise<BrowserPushState> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const reg = await registration();
  if (!reg) throw new Error('This browser couldn’t start notifications. Reload the page and try again.');
  await navigator.serviceWorker.ready;
  try {
    let sub = await reg.pushManager.getSubscription();
    // A subscription made with another key can't receive ours: start over.
    const key = sub?.options.applicationServerKey;
    if (sub && key && !sameKey(new Uint8Array(key), base64UrlToBytes(VAPID_PUBLIC_KEY))) {
      await sub.unsubscribe().catch(() => false);
      sub = null;
    }
    sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(VAPID_PUBLIC_KEY) });
    await save(sb, sub);
    return 'on';
  } catch (e) {
    if (e instanceof DOMException && /registration failed|push service/i.test(e.message)) {
      throw new Error('This browser couldn’t reach its push service. Check your connection (and any privacy settings that block notifications), then try again.');
    }
    throw e;
  }
}

export async function turnOffBrowserPush(sb: SupabaseClient): Promise<BrowserPushState> {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) {
    await sb.rpc('web_push_unsubscribe', { p_endpoint: sub.endpoint });
    await sub.unsubscribe().catch(() => false);
  }
  return 'off';
}

/** A test to every device: this browser, others turned on, and the phone app. */
export async function sendTestPush(sb: SupabaseClient): Promise<{ app_devices: number; browsers: number }> {
  const { data, error } = await sb.rpc('push_test');
  if (error) throw new Error(error.message);
  return data as { app_devices: number; browsers: number };
}

function sameKey(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

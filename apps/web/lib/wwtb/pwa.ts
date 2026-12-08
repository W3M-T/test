/**
 * WWTB on the home screen and push notifications, browser side.
 *
 * The service worker (app/wwtb/sw.js) shows pushes and opens WWTB when one is tapped; the manifest
 * (app/wwtb/manifest.webmanifest) makes WWTB installable. Push uses standard Web Push: the browser
 * subscribes with our public VAPID key and the worker signs with the matching private key
 * (VAPID_PRIVATE_KEY on the worker). On iPhone and iPad, push only works once WWTB is on the home
 * screen and opened from there.
 */

/**
 * Public half of the VAPID key pair. The worker's VAPID_PUBLIC_KEY must be the same (and its
 * VAPID_PRIVATE_KEY the matching private half). To use a new pair, set NEXT_PUBLIC_WWTB_VAPID_PUBLIC_KEY.
 */
export const WWTB_VAPID_PUBLIC_KEY =
  process.env.NEXT_PUBLIC_WWTB_VAPID_PUBLIC_KEY?.trim() || 'BPpuMLf_A3BRfz0zh0Jg4U94UtMpekYM4LPBkfZodv6i9rNqW7LM_CDb2MYdGQqguEMipFhChtuqaqYcZIhYQDA';

export function base64UrlToBytes(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4);
  const raw = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

export type Platform = 'ios' | 'android' | 'mac' | 'windows' | 'linux' | 'other';
export type Browser = 'safari' | 'chrome' | 'edge' | 'firefox' | 'samsung' | 'other';

export function platformOf(ua: string, maxTouchPoints = 0): Platform {
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'mac';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Linux|CrOS/i.test(ua)) return 'linux';
  return 'other';
}

export function browserOf(ua: string): Browser {
  if (/SamsungBrowser/i.test(ua)) return 'samsung';
  if (/Edg(e|A|iOS)?\//i.test(ua)) return 'edge';
  if (/Firefox|FxiOS/i.test(ua)) return 'firefox';
  if (/Chrome|CriOS|Chromium/i.test(ua)) return 'chrome';
  if (/Safari/i.test(ua)) return 'safari';
  return 'other';
}

/** "Chrome on Mac", "Safari on iPhone": shown in the device list. */
export function deviceLabel(ua: string, maxTouchPoints = 0): string {
  const b = { safari: 'Safari', chrome: 'Chrome', edge: 'Edge', firefox: 'Firefox', samsung: 'Samsung Internet', other: 'Browser' }[browserOf(ua)];
  const p = platformOf(ua, maxTouchPoints);
  const where = p === 'ios' ? (/iPad/i.test(ua) || maxTouchPoints > 1 && /Macintosh/i.test(ua) ? 'iPad' : 'iPhone')
    : { android: 'Android', mac: 'Mac', windows: 'Windows', linux: 'Linux', other: '' }[p];
  return where ? `${b} on ${where}` : b;
}

/** How to add WWTB to the home screen when the browser has no install button of its own. */
export function installSteps(platform: Platform, browser: Browser): string {
  if (platform === 'ios') {
    return browser === 'safari'
      ? 'Tap the Share button, then “Add to Home Screen”.'
      : 'Tap the Share button (in the address bar or the ⋯ menu), then “Add to Home Screen”. If you don’t see it, open wwtb.poddn.com in Safari.';
  }
  if (platform === 'android') return 'Open the browser menu (⋮), then “Install app” or “Add to Home screen”.';
  if (browser === 'safari') return 'In Safari, choose File, then “Add to Dock”.';
  if (browser === 'chrome' || browser === 'edge') return 'Click the install icon at the right end of the address bar, or open the browser menu and choose “Install WWTB”.';
  if (browser === 'firefox') return 'Firefox can’t install sites on computers. Bookmark WWTB, or open it in Chrome, Edge or Safari to install it.';
  return 'Use your browser’s menu to install this site or add it to your home screen.';
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
}

export function pushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

// ------------------------------------------------------------------ install prompt
/** Chrome/Edge/Android's install prompt, kept from page load until someone asks for it. */
export interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();
let watching = false;

export function watchInstallPrompt() {
  if (watching || typeof window === 'undefined') return;
  watching = true;
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    listeners.forEach((l) => l());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

export function installPrompt(): InstallPrompt | null {
  return deferred;
}

export function onInstallPrompt(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function usedInstallPrompt() {
  deferred = null;
  listeners.forEach((l) => l());
}

// ------------------------------------------------------------------ service worker
export async function registerWorker(base: string): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register(`${base}/sw.js`, { scope: `${base}/` });
  } catch {
    return null;
  }
}

/** The worker this page is under, registering it if needed. */
export async function workerRegistration(base: string): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return null;
  const existing = await navigator.serviceWorker.getRegistration(`${base}/`);
  return existing ?? registerWorker(base);
}

/** The app icon badge: unread chat messages (where the browser supports it). */
export function setBadge(n: number) {
  const nav = navigator as Navigator & { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
  try {
    if (n > 0) void nav.setAppBadge?.(n)?.catch(() => undefined);
    else void nav.clearAppBadge?.()?.catch(() => undefined);
  } catch {
    // not supported
  }
}

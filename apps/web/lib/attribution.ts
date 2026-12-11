/**
 * Where a visitor came from, for counting visits and sign-ups by source.
 *
 * On the first page of a browser session we read the landing path, the referring site's host name
 * (never the full referring URL) and any utm_* tags. That is sent once as a visit, and the first
 * one is kept in this browser's storage for 30 days so that, if the person signs up, the account
 * can be credited to where they first came from. Nothing here identifies a person.
 */

export type Source = {
  path: string;
  referrerHost: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
};

export type FirstTouch = Source & { at: number };

export const FIRST_TOUCH_KEY = 'poddn:first_touch';
export const VISIT_SENT_KEY = 'poddn:visit_sent';
export const CLAIMED_KEY = 'poddn:source_claimed';
export const FIRST_TOUCH_TTL_MS = 30 * 24 * 60 * 60_000;

const OWN_HOST = /(^|\.)poddn\.com$/i;

function clean(v: string | null | undefined, max: number): string | null {
  const s = (v ?? '').trim().toLowerCase().slice(0, max);
  return s ? s : null;
}

/** Host name of a referrer URL, without "www.", or null for none, our own site or junk. */
export function referrerHost(referrer: string | null | undefined): string | null {
  if (!referrer) return null;
  try {
    const u = new URL(referrer);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (!host || OWN_HOST.test(host)) return null;
    // Android apps send android-app://…; anything odd isn't worth storing.
    return /^[a-z0-9.-]+$/.test(host) ? host.slice(0, 120) : null;
  } catch {
    return null;
  }
}

/** The source of this page view: path, referring host and utm tags. */
export function readSource(href: string, referrer: string | null | undefined): Source {
  const u = new URL(href);
  const q = u.searchParams;
  return {
    path: u.pathname.slice(0, 200) || '/',
    referrerHost: referrerHost(referrer),
    utmSource: clean(q.get('utm_source') ?? q.get('ref'), 80),
    utmMedium: clean(q.get('utm_medium'), 80),
    utmCampaign: clean(q.get('utm_campaign'), 120),
  };
}

/** True when the view carries any outside signal (a referring site or a utm tag). */
export function hasOutsideSignal(s: Source): boolean {
  return Boolean(s.referrerHost || s.utmSource || s.utmMedium || s.utmCampaign);
}

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function readFirstTouch(store: Store, now = Date.now()): FirstTouch | null {
  try {
    const raw = store.getItem(FIRST_TOUCH_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw) as FirstTouch;
    if (typeof v?.at !== 'number' || typeof v.path !== 'string' || now - v.at > FIRST_TOUCH_TTL_MS || v.at > now + 60_000) return null;
    return v;
  } catch {
    return null;
  }
}

/**
 * Keeps the first source this browser arrived with. A later visit that carries a referrer or utm
 * tag replaces a stored one that carried none (someone who typed the address, then came back from
 * a link), so the credit goes to the first place that actually sent them.
 */
export function rememberFirstTouch(store: Store, s: Source, now = Date.now()): FirstTouch {
  const prev = readFirstTouch(store, now);
  if (prev && (hasOutsideSignal(prev) || !hasOutsideSignal(s))) return prev;
  const next: FirstTouch = { ...s, at: now };
  try { store.setItem(FIRST_TOUCH_KEY, JSON.stringify(next)); } catch { /* storage blocked */ }
  return next;
}

/** Pages that aren't the public site: the team board and the staff consoles aren't visits. */
export function isTrackedPath(hostname: string, path: string): boolean {
  if (hostname.startsWith('wwtb.') || path.startsWith('/wwtb')) return false;
  if (path.startsWith('/admin') || path.startsWith('/mod')) return false;
  return true;
}

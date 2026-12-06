/**
 * First-party analytics from the web app, the same as the mobile app: events go to our own
 * Postgres through track_event (the Privacy Policy's "first-party analytics stored in our own
 * database"). No third-party tracker, no content in props. Fire-and-forget: a failed or slow
 * call never blocks or breaks the page. track_event ignores signed-out callers.
 */
import type { AnalyticsEvent } from '@poddn/core';
import type { SupabaseClient } from '@supabase/supabase-js';

type Props = Record<string, string | number | boolean | null>;

export function track(sb: SupabaseClient | null, event: AnalyticsEvent, props: Props = {}): void {
  if (!sb) return;
  try {
    void Promise.resolve(sb.rpc('track_event', { p_name: event, p_props: { platform: 'web', ...props } })).catch(() => {});
  } catch { /* analytics must never throw into the UI */ }
}

/** One app_open per browser per 30 minutes is enough to see who came back and when. */
export const APP_OPEN_EVERY_MS = 30 * 60_000;
export const APP_OPEN_KEY = 'poddn:app_open_at';

type Store = Pick<Storage, 'getItem' | 'setItem'>;

/** Sends app_open if someone is signed in and none was sent from this browser in the last 30 minutes. */
export async function trackAppOpen(sb: SupabaseClient, store: Store, now = Date.now()): Promise<boolean> {
  const last = Number(store.getItem(APP_OPEN_KEY) ?? 0);
  if (Number.isFinite(last) && now - last >= 0 && now - last < APP_OPEN_EVERY_MS) return false;
  const { data } = await sb.auth.getSession();
  if (!data.session) return false;
  store.setItem(APP_OPEN_KEY, String(now));
  track(sb, 'app_open');
  return true;
}

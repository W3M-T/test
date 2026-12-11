'use client';
/**
 * Counts one visit per browser tab session (landing page, referring site, utm tags) and, once
 * someone with a new account is signed in on this browser, credits the account to where this
 * browser first came from. See lib/attribution.ts. Renders nothing and never blocks the page.
 */
import { useEffect } from 'react';
import { CLAIMED_KEY, isTrackedPath, readSource, rememberFirstTouch, VISIT_SENT_KEY } from '@/lib/attribution';
import { browserSupabase } from '@/lib/client-data';

export function VisitBeacon() {
  useEffect(() => {
    const sb = browserSupabase();
    if (!sb) return;
    const { hostname, pathname, href } = window.location;
    if (!isTrackedPath(hostname, pathname)) return;
    try {
      const src = readSource(href, document.referrer);
      const first = rememberFirstTouch(window.localStorage, src);
      if (!window.sessionStorage.getItem(VISIT_SENT_KEY)) {
        window.sessionStorage.setItem(VISIT_SENT_KEY, '1');
        void Promise.resolve(sb.rpc('record_visit', {
          p_path: src.path, p_referrer_host: src.referrerHost,
          p_utm_source: src.utmSource, p_utm_medium: src.utmMedium, p_utm_campaign: src.utmCampaign,
        })).catch(() => {});
      }
      if (window.localStorage.getItem(CLAIMED_KEY)) return;
      void (async () => {
        const { data } = await sb.auth.getSession();
        if (!data.session) return;
        const { error } = await sb.rpc('claim_signup_source', {
          p_platform: 'web', p_landing_path: first.path, p_referrer_host: first.referrerHost,
          p_utm_source: first.utmSource, p_utm_medium: first.utmMedium, p_utm_campaign: first.utmCampaign,
          p_first_seen_at: new Date(first.at).toISOString(),
        });
        // Claimed, already claimed, or the account is older than 3 days: either way, done here.
        if (!error) window.localStorage.setItem(CLAIMED_KEY, '1');
      })().catch(() => {});
    } catch { /* storage blocked: skip tracking */ }
  }, []);
  return null;
}

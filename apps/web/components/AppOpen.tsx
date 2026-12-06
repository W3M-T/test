'use client';
/**
 * Records that a signed-in person opened Poddn on the web (at most once per 30 minutes per
 * browser), on load and whenever the tab comes back into view. Renders nothing.
 */
import { useEffect } from 'react';
import { trackAppOpen } from '@/lib/analytics';
import { browserSupabase } from '@/lib/client-data';

export function AppOpen() {
  useEffect(() => {
    const sb = browserSupabase();
    if (!sb) return;
    // WWTB (the team board on wwtb.poddn.com) is an internal tool, not an app open.
    if (window.location.hostname.startsWith('wwtb.') || window.location.pathname.startsWith('/wwtb')) return;
    const ping = () => {
      if (document.visibilityState !== 'visible') return;
      try { void trackAppOpen(sb, window.localStorage).catch(() => {}); } catch { /* storage blocked */ }
    };
    ping();
    document.addEventListener('visibilitychange', ping);
    return () => document.removeEventListener('visibilitychange', ping);
  }, []);
  return null;
}

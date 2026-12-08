/**
 * Keeps the installed app on the latest published JavaScript (EAS Update), so a change shipped to
 * the `production` channel reaches phones without a store release, the way a web page refresh does.
 *
 * - Checks when the app opens and each time it comes back to the foreground (at most every 5 min),
 *   and downloads a new update in the background.
 * - Switches to it the next time the app comes back to the foreground, but only at a safe moment:
 *   nothing playing or being narrated, and not on the recorder (recording, reviewing or posting).
 *   Otherwise expo-updates still launches it on the next cold start.
 * Off in development and in builds without expo-updates (Expo Go, web).
 */
import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Updates from 'expo-updates';
import { usePathname } from 'expo-router';
import { usePlayer } from '@/providers/player';

const CHECK_EVERY_MS = 5 * 60_000;

/** Pure rule for when a downloaded update may replace the running app. */
export function safeToReload(s: { pending: boolean; cameToForeground: boolean; playing: boolean; narrating: boolean; pathname: string }): boolean {
  if (!s.pending || !s.cameToForeground) return false;
  if (s.playing || s.narrating) return false;
  return !s.pathname.startsWith('/record');
}

export function useLiveUpdates() {
  const player = usePlayer();
  const pathname = usePathname();
  // Latest values for the AppState listener, which is registered once.
  const live = useRef({ playing: false, narrating: false, pathname: '/' });
  live.current = { playing: player.playing || player.buffering, narrating: player.narrating, pathname };
  const pending = useRef(false);
  const lastCheck = useRef(0);
  const busy = useRef(false);
  const lastState = useRef<AppStateStatus | null>((AppState.currentState as AppStateStatus | null | undefined) ?? null);

  useEffect(() => {
    if (__DEV__ || !Updates.isEnabled) return;

    const check = async () => {
      if (busy.current || pending.current || Date.now() - lastCheck.current < CHECK_EVERY_MS) return;
      busy.current = true;
      lastCheck.current = Date.now();
      try {
        const res = await Updates.checkForUpdateAsync();
        if (res.isAvailable) {
          const fetched = await Updates.fetchUpdateAsync();
          if (fetched.isNew) pending.current = true;
        }
      } catch {
        // Offline or the update server is unreachable: try again on the next foreground.
      } finally {
        busy.current = false;
      }
    };

    void check();
    const sub = AppState.addEventListener('change', (next) => {
      const cameToForeground = next === 'active' && lastState.current !== 'active';
      lastState.current = next;
      if (!cameToForeground) return;
      if (safeToReload({ pending: pending.current, cameToForeground, ...live.current })) {
        void Updates.reloadAsync().catch(() => {});
        return;
      }
      void check();
    });
    return () => sub.remove();
  }, []);
}

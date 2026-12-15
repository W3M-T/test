/**
 * Keeps the installed app on the latest published JavaScript (EAS Update), so a change shipped to
 * the `production` channel reaches phones without a store release, the way a web page refresh does.
 *
 * - On a cold start, while the splash screen is still up, checks for an update and, if one comes
 *   down within a few seconds, switches to it before anything is on screen (`startupUpdate`).
 *   expo-updates on its own only downloads after launch and uses the update on the *next* cold
 *   start, and iOS rarely cold-starts an app, so phones could sit on old code for days.
 * - If the download takes longer, it carries on in the background, and so do the checks each time
 *   the app comes back to the foreground (at most every 5 min).
 * - A downloaded update is switched to when the app comes back to the foreground, but only at a
 *   safe moment: nothing playing or being narrated, and not on the recorder (recording, reviewing
 *   or posting). Otherwise expo-updates still launches it on the next cold start.
 * Off in development and in builds without expo-updates (Expo Go, web).
 */
import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import * as Updates from 'expo-updates';
import { usePathname } from 'expo-router';
import { usePlayer } from '@/providers/player';

const CHECK_EVERY_MS = 5 * 60_000;
/** How long a cold start may keep the splash screen up waiting for a new update. */
export const STARTUP_WAIT_MS = 4_000;

const enabled = () => !__DEV__ && Updates.isEnabled;

/** A newer update has been downloaded and will be used on the next reload. */
let pending = false;
let inFlight: Promise<boolean> | null = null;
let lastCheck = 0;

/** Check and download, once at a time. Resolves true when a new update is ready to switch to. */
function checkAndFetch(): Promise<boolean> {
  if (pending) return Promise.resolve(true);
  if (inFlight) return inFlight;
  lastCheck = Date.now();
  inFlight = (async () => {
    try {
      const res = await Updates.checkForUpdateAsync();
      if (!res.isAvailable) return false;
      const fetched = await Updates.fetchUpdateAsync();
      if (fetched.isNew) pending = true;
      return pending;
    } catch {
      // Offline or the update server is unreachable: try again on the next foreground.
      return false;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

const timeout = (ms: number) => new Promise<false>((resolve) => setTimeout(() => resolve(false), ms));

let startup: Promise<void> | null = null;

/**
 * Run once on a cold start, before the splash screen hides. If a new update downloads within
 * `STARTUP_WAIT_MS`, the app reloads into it straight away, so the person never sees the old
 * version. Resolves (without reloading) when there is nothing new, when it takes too long, or when
 * updates are off; a slow download keeps going and is picked up on the next foreground.
 */
export function startupUpdate(): Promise<void> {
  if (startup) return startup;
  startup = (async () => {
    if (!enabled()) return;
    const ready = await Promise.race([checkAndFetch(), timeout(STARTUP_WAIT_MS)]);
    if (ready) await Updates.reloadAsync().catch(() => {});
  })();
  return startup;
}

/** Pure rule for when a downloaded update may replace the running app. */
export function safeToReload(s: { pending: boolean; cameToForeground: boolean; playing: boolean; narrating: boolean; pathname: string }): boolean {
  if (!s.pending || !s.cameToForeground) return false;
  if (s.playing || s.narrating) return false;
  // Not mid-recording, and not inside WWTB (a reload would drop a half-typed chat message).
  return !s.pathname.startsWith('/record') && !s.pathname.startsWith('/wwtb');
}

/** What the app is running, for Settings: the store build's own code, or an update and its date. */
export function runningVersion(appVersion: string | undefined): string {
  const v = appVersion ? `Version ${appVersion}` : 'Version';
  if (!Updates.isEnabled || Updates.isEmbeddedLaunch || !Updates.createdAt) return v;
  const when = Updates.createdAt.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  return `${v} · updated ${when}`;
}

export function useLiveUpdates() {
  const player = usePlayer();
  const pathname = usePathname();
  // Latest values for the AppState listener, which is registered once.
  const live = useRef({ playing: false, narrating: false, pathname: '/' });
  live.current = { playing: player.playing || player.buffering, narrating: player.narrating, pathname };
  const lastState = useRef<AppStateStatus | null>((AppState.currentState as AppStateStatus | null | undefined) ?? null);

  useEffect(() => {
    if (!enabled()) return;

    const check = () => {
      if (pending || Date.now() - lastCheck < CHECK_EVERY_MS) return;
      void checkAndFetch();
    };

    // The startup check usually ran a moment ago; this only fires if it didn't.
    check();
    const sub = AppState.addEventListener('change', (next) => {
      const cameToForeground = next === 'active' && lastState.current !== 'active';
      lastState.current = next;
      if (!cameToForeground) return;
      if (safeToReload({ pending, cameToForeground, ...live.current })) {
        void Updates.reloadAsync().catch(() => {});
        return;
      }
      check();
    });
    return () => sub.remove();
  }, []);
}

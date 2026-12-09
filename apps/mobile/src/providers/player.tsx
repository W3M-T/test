/**
 * The playback engine. The visible feed and the system audio playlist are the same
 * thing: every queue is loaded into one expo-audio AudioPlaylist with lock-screen
 * next/previous enabled, so Bluetooth controls on glasses, earbuds and cars move through
 * blurbs exactly like a swipe does. Screens observe `index` and scroll to match.
 */
import { type BlurbCard, type ListenSource, getTopic, isCompletedListen, narratorIntro, toGlanceCard, nameOf } from '@poddn/core';
import { setAudioModeAsync, useAudioPlaylist, useAudioPlaylistStatus } from 'expo-audio';
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { audioSourceFor } from '@/lib/audio-source';
import { config } from '@/lib/config';
import { say, hush } from '@/lib/narrator';
import { useSettings } from './settings';

export interface PlayerState {
  queueKey: string | null;
  queue: BlurbCard[];
  index: number;
  current: BlurbCard | null;
  playing: boolean;
  buffering: boolean;
  positionMs: number;
  durationMs: number;
  rate: number;
  /** True while the hands-free narrator is speaking an intro. */
  narrating: boolean;
}

export interface PlayerControls {
  setQueue: (key: string, items: BlurbCard[], startIndex?: number, opts?: { autoplay?: boolean; source?: ListenSource }) => void;
  append: (key: string, items: BlurbCard[]) => void;
  /**
   * The list behind queue `key` changed (new pages, blocked authors filtered out, a refetch):
   * rebuild the queue by id, keeping the current track playing if it's still there.
   */
  sync: (key: string, items: BlurbCard[]) => void;
  /** Stop and forget the queue (sign-out / account switch). */
  reset: () => void;
  skipTo: (index: number) => void;
  next: () => void;
  previous: () => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  replay: () => void;
  seek: (ms: number) => void;
  setRate: (rate: number) => void;
  /**
   * Hold-to-speed: while `on`, play at HOLD_RATE (or the listener's own rate if that's faster)
   * without touching their saved speed; `false` puts their speed back.
   */
  boost: (on: boolean) => void;
  stop: () => void;
  /** Force the narrator for this session (hands-free mode) regardless of settings. */
  setHandsFree: (on: boolean) => void;
  handsFree: boolean;
}

/** Speed while a finger is held on the pod (like Instagram's hold-to-speed-up). */
export const HOLD_RATE = 2;

const StateContext = createContext<PlayerState | null>(null);
const ControlsContext = createContext<PlayerControls | null>(null);

const RATES = [0.8, 1, 1.25, 1.5, 2];
export const PLAYBACK_RATES = RATES;

function lockScreenMetadata(b: BlurbCard) {
  const glance = toGlanceCard(b);
  return {
    title: glance.line2,
    artist: nameOf(b.author, b.is_anonymous),
    albumTitle: `Poddn · ${getTopic(b.topic)?.name ?? 'For You'}`,
    artworkUrl: b.author.avatar_url ?? (config.demo ? undefined : `${config.webUrl}/icon-512.png`),
  };
}

export function PlayerProvider({ children }: { children: ReactNode }) {
  const { settings } = useSettings();
  const playlist = useAudioPlaylist({ sources: [], loop: 'none', updateInterval: 200 });
  const status = useAudioPlaylistStatus(playlist);

  const [queueKey, setQueueKey] = useState<string | null>(null);
  const [queue, setQueueState] = useState<BlurbCard[]>([]);
  const [index, setIndex] = useState(0);
  const [rate, setRateState] = useState(settings.playback_rate);
  const rateRef = useRef(rate);
  rateRef.current = rate;
  const [narrating, setNarrating] = useState(false);
  const [handsFree, setHandsFree] = useState(false);

  const queueRef = useRef<BlurbCard[]>([]);
  const keyRef = useRef<string | null>(null);
  const sourceRef = useRef<ListenSource>('feed');
  const maxPosRef = useRef<Map<number, number>>(new Map());
  const heardRef = useRef<Set<string>>(new Set());
  const lockScreenRef = useRef(false);
  const lastAnnouncedRef = useRef<string | null>(null);
  const narrateRef = useRef({ narrator: settings.narrator, handsFree: false });
  narrateRef.current = { narrator: settings.narrator, handsFree };

  // Settings load from storage after the first render: apply the saved rate once it arrives
  // (and whenever it's changed in Settings).
  useEffect(() => {
    setRateState(settings.playback_rate);
    playlist.playbackRate = settings.playback_rate;
  }, [settings.playback_rate, playlist]);

  // Audio session: background playback + lock-screen controls require doNotMix.
  useEffect(() => {
    setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(() => {});
  }, []);

  // Track furthest position reached per index (for listen analytics).
  useEffect(() => {
    const i = status.currentIndex ?? 0;
    const ms = (status.currentTime ?? 0) * 1000;
    const prev = maxPosRef.current.get(i) ?? 0;
    if (ms > prev) maxPosRef.current.set(i, ms);
  }, [status.currentIndex, status.currentTime]);

  const reportListen = useCallback((i: number) => {
    const b = queueRef.current[i];
    const listened = maxPosRef.current.get(i) ?? 0;
    maxPosRef.current.delete(i);
    if (!b || listened < 1500) return;
    const replay = heardRef.current.has(b.id);
    heardRef.current.add(b.id);
    const completed = isCompletedListen(listened, b.duration_ms);
    track(completed ? 'listen_complete' : 'skip', { source: sourceRef.current, kind: b.kind, topic: b.topic, pct: Math.round((listened / Math.max(1, b.duration_ms)) * 100) });
    getApi()
      .recordListen({
        blurb_id: b.id,
        listened_ms: listened,
        completed,
        replay,
        source: sourceRef.current,
      })
      .catch(() => {});
  }, []);

  const announce = useCallback(async (i: number) => {
    const b = queueRef.current[i];
    const { narrator, handsFree: hf } = narrateRef.current;
    if (!b || !(narrator || hf)) return;
    // skipTo + trackChanged can both ask for the same intro; say it once.
    const stamp = `${keyRef.current}:${i}:${b.id}`;
    if (lastAnnouncedRef.current === stamp) return;
    lastAnnouncedRef.current = stamp;
    playlist.pause();
    setNarrating(true);
    await say(narratorIntro(b));
    setNarrating(false);
    if (queueRef.current[playlist.currentIndex]?.id === b.id) playlist.play();
  }, [playlist]);

  // Track changes come from swipes (skipTo), auto-advance, and Bluetooth/lock-screen buttons.
  useEffect(() => {
    const sub = playlist.addListener('trackChanged', ({ currentIndex, previousIndex }) => {
      if (previousIndex !== currentIndex && previousIndex >= 0) reportListen(previousIndex);
      setIndex(currentIndex);
      const b = queueRef.current[currentIndex];
      if (b && lockScreenRef.current) playlist.updateLockScreenMetadata(lockScreenMetadata(b));
      announce(currentIndex);
    });
    return () => sub.remove();
  }, [playlist, reportListen, announce]);

  // End of queue: report the final listen.
  useEffect(() => {
    if (status.didJustFinish && status.currentIndex === queueRef.current.length - 1) reportListen(status.currentIndex);
  }, [status.didJustFinish, status.currentIndex, reportListen]);

  const activateLockScreen = useCallback((b: BlurbCard | undefined) => {
    if (!b) return;
    if (!lockScreenRef.current) {
      playlist.setActiveForLockScreen(true, lockScreenMetadata(b), {
        showNextTrack: true, showPreviousTrack: true, showSeekBackward: false, showSeekForward: false,
      });
      lockScreenRef.current = true;
    } else {
      playlist.updateLockScreenMetadata(lockScreenMetadata(b));
    }
  }, [playlist]);

  const setQueue = useCallback<PlayerControls['setQueue']>((key, all, startIndex = 0, opts = {}) => {
    // Held/removed blurbs come back with audio_url null — skip them, keeping the requested start item.
    const wanted = all[startIndex];
    const items = all.filter((b) => !!b.audio_url);
    startIndex = Math.max(0, wanted ? items.indexOf(wanted) : 0);
    const autoplay = opts.autoplay ?? true;
    if (keyRef.current) reportListen(playlist.currentIndex);
    keyRef.current = key;
    sourceRef.current = opts.source ?? 'feed';
    queueRef.current = items;
    maxPosRef.current.clear();
    lastAnnouncedRef.current = null;
    setQueueKey(key);
    setQueueState(items);
    playlist.clear();
    for (const b of items) playlist.add(audioSourceFor(b.audio_url));
    const start = Math.max(0, Math.min(startIndex, items.length - 1));
    setIndex(start);
    if (items.length === 0) return;
    if (start > 0) playlist.skipTo(start);
    playlist.playbackRate = rate;
    if (autoplay) {
      activateLockScreen(items[start]);
      playlist.play();
      announce(start);
    }
  }, [playlist, rate, reportListen, activateLockScreen, announce]);

  const append = useCallback<PlayerControls['append']>((key, items) => {
    if (key !== keyRef.current) return;
    const known = new Set(queueRef.current.map((b) => b.id));
    const fresh = items.filter((b) => !known.has(b.id) && !!b.audio_url);
    if (!fresh.length) return;
    queueRef.current = [...queueRef.current, ...fresh];
    setQueueState(queueRef.current);
    for (const b of fresh) playlist.add(audioSourceFor(b.audio_url));
  }, [playlist]);

  const sync = useCallback<PlayerControls['sync']>((key, all) => {
    if (key !== keyRef.current) return;
    const prev = queueRef.current;
    const next = all.filter((b) => !!b.audio_url);
    const nextIds = new Set(next.map((b) => b.id));
    const prevIds = new Set(prev.map((b) => b.id));
    const kept = prev.filter((b) => nextIds.has(b.id));
    const keptInNextOrder = next.filter((b) => prevIds.has(b.id));
    const unchanged = kept.length === prev.length && next.length === prev.length;
    if (unchanged && kept.every((b, i) => next[i]!.id === b.id)) {
      // Same tracks in the same order: just take the fresher card data.
      if (next.every((b, i) => b === prev[i])) return;
      queueRef.current = next;
      setQueueState(next);
      return;
    }
    const curIndex = playlist.currentIndex;
    const cur = prev[curIndex];
    const wasPlaying = playlist.playing;
    const sameOrder = kept.every((b, i) => keptInNextOrder[i]!.id === b.id);
    if (!sameOrder || kept.length === 0) {
      // Reordered (or nothing in common): rebuild, resuming the current track where it was.
      const at = playlist.currentTime;
      const start = cur ? next.findIndex((b) => b.id === cur.id) : -1;
      setQueue(key, next, Math.max(0, start), { autoplay: wasPlaying, source: sourceRef.current });
      if (start >= 0 && at > 0) playlist.seekTo(at);
      return;
    }
    // Remap per-index listen progress to ids before indices shift.
    const progress = new Map<string, number>();
    prev.forEach((b, i) => { const ms = maxPosRef.current.get(i); if (ms !== undefined) progress.set(b.id, ms); });
    const curRemoved = !!cur && !nextIds.has(cur.id);
    if (curRemoved) reportListen(curIndex);
    let removedBefore = 0;
    for (let i = prev.length - 1; i >= 0; i--) {
      if (nextIds.has(prev[i]!.id)) continue;
      if (i < curIndex) removedBefore++;
      playlist.remove(i);
    }
    // The playlist now holds `kept`; insert new tracks at their final positions, front to back.
    let length = kept.length;
    next.forEach((b, i) => {
      if (prevIds.has(b.id)) return;
      if (i >= length) playlist.add(audioSourceFor(b.audio_url));
      else playlist.insert(audioSourceFor(b.audio_url), i);
      length++;
    });
    queueRef.current = next;
    setQueueState(next);
    maxPosRef.current = new Map();
    next.forEach((b, i) => { const ms = progress.get(b.id); if (ms !== undefined) maxPosRef.current.set(i, ms); });
    if (next.length === 0) {
      hush();
      playlist.pause();
      setIndex(0);
      return;
    }
    if (cur && !curRemoved) {
      const target = next.findIndex((b) => b.id === cur.id);
      if (playlist.currentIndex !== target) playlist.skipTo(target);
      setIndex(target);
      return;
    }
    // The playing track was dropped (e.g. its author was just blocked): move on to what took its place.
    const target = Math.max(0, Math.min(curIndex - removedBefore, next.length - 1));
    hush();
    playlist.skipTo(target);
    setIndex(target);
    if (wasPlaying) {
      activateLockScreen(next[target]);
      playlist.play();
      announce(target);
    } else {
      playlist.pause();
    }
  }, [playlist, setQueue, reportListen, activateLockScreen, announce]);

  const reset = useCallback(() => {
    hush();
    playlist.pause();
    playlist.clear();
    if (lockScreenRef.current) {
      playlist.clearLockScreenControls();
      lockScreenRef.current = false;
    }
    keyRef.current = null;
    queueRef.current = [];
    maxPosRef.current.clear();
    heardRef.current.clear();
    lastAnnouncedRef.current = null;
    setQueueKey(null);
    setQueueState([]);
    setIndex(0);
  }, [playlist]);

  const skipTo = useCallback((i: number) => {
    if (i < 0 || i >= queueRef.current.length || i === playlist.currentIndex) return;
    hush();
    playlist.skipTo(i);
    activateLockScreen(queueRef.current[i]);
    playlist.play();
  }, [playlist, activateLockScreen]);

  const controls = useMemo<PlayerControls>(() => ({
    setQueue,
    append,
    sync,
    reset,
    skipTo,
    next: () => skipTo(playlist.currentIndex + 1),
    previous: () => {
      // Like every audio app: "previous" restarts the current blurb if you're > 3s in.
      if (playlist.currentTime > 3) playlist.seekTo(0);
      else skipTo(playlist.currentIndex - 1);
    },
    play: () => {
      activateLockScreen(queueRef.current[playlist.currentIndex]);
      if (status.didJustFinish || (playlist.duration > 0 && playlist.currentTime >= playlist.duration - 0.2)) playlist.seekTo(0);
      playlist.play();
    },
    pause: () => {
      hush();
      playlist.pause();
    },
    toggle: () => {
      if (playlist.playing) {
        hush();
        playlist.pause();
      } else {
        activateLockScreen(queueRef.current[playlist.currentIndex]);
        playlist.play();
      }
    },
    replay: () => {
      playlist.seekTo(0);
      playlist.play();
    },
    seek: (ms: number) => {
      playlist.seekTo(Math.max(0, ms / 1000));
    },
    setRate: (r: number) => {
      setRateState(r);
      playlist.playbackRate = r;
    },
    boost: (on: boolean) => {
      playlist.playbackRate = on ? Math.max(HOLD_RATE, rateRef.current) : rateRef.current;
    },
    stop: () => {
      hush();
      playlist.pause();
      if (lockScreenRef.current) {
        playlist.clearLockScreenControls();
        lockScreenRef.current = false;
      }
    },
    setHandsFree,
    handsFree,
  }), [setQueue, append, sync, reset, skipTo, playlist, activateLockScreen, status.didJustFinish, handsFree]);

  const current = queue[index] ?? null;
  const state = useMemo<PlayerState>(() => ({
    queueKey,
    queue,
    index,
    current,
    playing: status.playing,
    buffering: status.isBuffering,
    positionMs: (status.currentTime ?? 0) * 1000,
    durationMs: status.duration > 0 ? status.duration * 1000 : current?.duration_ms ?? 0,
    rate,
    narrating,
  }), [queueKey, queue, index, current, status.playing, status.isBuffering, status.currentTime, status.duration, rate, narrating]);

  return (
    <ControlsContext.Provider value={controls}>
      <StateContext.Provider value={state}>{children}</StateContext.Provider>
    </ControlsContext.Provider>
  );
}

export function usePlayer(): PlayerState {
  const ctx = useContext(StateContext);
  if (!ctx) throw new Error('usePlayer outside PlayerProvider');
  return ctx;
}

export function usePlayerControls(): PlayerControls {
  const ctx = useContext(ControlsContext);
  if (!ctx) throw new Error('usePlayerControls outside PlayerProvider');
  return ctx;
}

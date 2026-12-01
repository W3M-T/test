/**
 * The playback engine. The visible feed and the system audio playlist are the same
 * thing: every queue is loaded into one expo-audio AudioPlaylist with lock-screen
 * next/previous enabled, so Bluetooth controls on glasses, earbuds and cars move through
 * blurbs exactly like a swipe does. Screens observe `index` and scroll to match.
 */
import {
  type BlurbCard, type ListenSource, getTopic, isCompletedListen, narratorIntro, toGlanceCard,
} from '@poddn/core';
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
  skipTo: (index: number) => void;
  next: () => void;
  previous: () => void;
  play: () => void;
  pause: () => void;
  toggle: () => void;
  replay: () => void;
  seek: (ms: number) => void;
  setRate: (rate: number) => void;
  stop: () => void;
  /** Force the narrator for this session (hands-free mode) regardless of settings. */
  setHandsFree: (on: boolean) => void;
  handsFree: boolean;
}

const StateContext = createContext<PlayerState | null>(null);
const ControlsContext = createContext<PlayerControls | null>(null);

const RATES = [0.8, 1, 1.25, 1.5, 2];
export const PLAYBACK_RATES = RATES;

function lockScreenMetadata(b: BlurbCard) {
  const glance = toGlanceCard(b);
  return {
    title: glance.line2,
    artist: b.is_anonymous ? 'Anonymous' : b.author.display_name || `@${b.author.handle}`,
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
  }), [setQueue, append, skipTo, playlist, activateLockScreen, status.didJustFinish, handsFree]);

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

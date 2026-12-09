/**
 * The playback engine. The visible feed and the system audio playlist are the same
 * thing: every queue is loaded into one expo-audio AudioPlaylist with lock-screen
 * next/previous enabled, so Bluetooth controls on glasses, earbuds and cars move through
 * blurbs exactly like a swipe does. Screens observe `index` and scroll to match.
 *
 * Sound off (the feed's default until someone taps for sound): the playlist is left empty, so no
 * audio is downloaded, and a clock moves the big captions instead. Turning the sound on loads the
 * playlist and starts the audio where the captions were. Whether sound is on is decided by
 * soundDecision in @poddn/core: hands-free mode, the narrator, voice commands and screen readers
 * always get sound, and so does every queue that isn't a big-captions feed.
 */
import {
  type BlurbCard, type CaptionClock, type ListenSource, type SoundContext, captionClock, clockEnded, clockPause, clockPlay,
  clockRunning, clockSeek, clockSetRate, clockTime, getTopic, heardOutcome, heardSince, isCompletedListen, narratorIntro, nextSoundPref, readOutcome,
  soundDecision, toGlanceCard, nameOf,
} from '@poddn/core';
import { setAudioModeAsync, useAudioPlaylist, useAudioPlaylistStatus } from 'expo-audio';
import {
  createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode,
} from 'react';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useScreenReader } from '@/hooks/use-accessibility';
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
  /** Sound is off for this queue: captions run on a clock and no audio is loaded. */
  silent: boolean;
  /** A pod read with the sound off reached its end: the end card shows, and nothing moves on. */
  ended: boolean;
  /** Hands-free, narrator, voice or a screen reader: always sound, and no sound switch is shown. */
  audioFirst: boolean;
}

export interface PlayerControls {
  /**
   * `captions`: this surface shows big captions (the feeds), so it may play with the sound off.
   * Every other queue (hands-free, pod pages, lists, conversations) always plays with sound.
   */
  setQueue: (key: string, items: BlurbCard[], startIndex?: number, opts?: { autoplay?: boolean; source?: ListenSource; captions?: boolean }) => void;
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
  /**
   * Turn the feed's sound on or off. It sticks: every pod after this one, and the next launch.
   * Turning it on starts the audio where the captions are.
   */
  setSound: (on: boolean) => void;
  /** A voice command was spoken: the rest of this session plays with sound. */
  voiceLed: () => void;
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
  const { settings, sound: storedSound, setSound: rememberSound, captionSize } = useSettings();
  const screenReader = useScreenReader();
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
  /** Pods where the sound came on part-way: the position (ms) it came on at, by pod id. */
  const unmutedAtRef = useRef<Map<string, number>>(new Map());
  const lockScreenRef = useRef(false);
  const lastAnnouncedRef = useRef<string | null>(null);
  const narrateRef = useRef({ narrator: settings.narrator, handsFree: false });
  narrateRef.current = { narrator: settings.narrator, handsFree };

  // ---- sound on or off -------------------------------------------------------------------
  const [voiceLed, setVoiceLed] = useState(false);
  /** The current queue belongs to a big-captions feed. */
  const [captionQueue, setCaptionQueue] = useState(false);
  const soundCtx: SoundContext = { stored: storedSound, handsFree, screenReader, narrator: settings.narrator, voice: voiceLed };
  const soundCtxRef = useRef(soundCtx);
  soundCtxRef.current = soundCtx;
  const decision = soundDecision(soundCtx);
  const soundRef = useRef(decision.sound);
  soundRef.current = decision.sound;
  const captionSizeRef = useRef(captionSize);
  captionSizeRef.current = captionSize;

  /** The clock is in charge: sound is off, the playlist is empty. */
  const quietRef = useRef(false);
  const [quiet, setQuiet] = useState(false);
  const clockRef = useRef<CaptionClock>(captionClock(0));
  const [clockMs, setClockMs] = useState(0);
  const [clockPlaying, setClockPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const indexRef = useRef(0);
  /** Time spent reading the current pod with the sound off. */
  const readRef = useRef({ ms: 0, last: 0 });
  /** Playback is wanted (autoplay, or play was pressed), even if the clock is waiting. */
  const intentRef = useRef(false);
  /** The sound was just switched on by hand: play, whatever the clock was doing. */
  const tappedRef = useRef(false);
  /** While the playlist is rebuilt for sound, ignore track changes until it reaches this index. */
  const expectIndexRef = useRef<number | null>(null);
  /** Where the audio should pick up after the sound comes on, until it gets there. */
  const [handover, setHandover] = useState<number | null>(null);
  const handoverRef = useRef<{ ms: number; index: number; play: boolean; seeked: boolean; again: boolean } | null>(null);

  const curIndex = useCallback(() => (quietRef.current ? indexRef.current : playlist.currentIndex), [playlist]);

  /** With the sound off there has to be something to read, or the pod waits for sound. */
  const readable = (b: BlurbCard | undefined) => !!b && captionSizeRef.current !== 'off' && b.transcript_segments.length > 0;

  /** Report what was read of pod `i` with the sound off. Never a listen. */
  const reportRead = useCallback((i: number) => {
    const b = queueRef.current[i];
    const r = readOutcome(readRef.current.ms, b?.duration_ms ?? 0);
    readRef.current.ms = 0;
    if (!b || !r.record) return;
    getApi().recordRead({ blurb_id: b.id, read_ms: r.read_ms, completed: r.completed, source: sourceRef.current }).catch(() => {});
  }, []);

  /** Put the clock on pod `i` at `atMs`, moving if `run`. */
  const quietStart = useCallback((i: number, atMs: number, run: boolean) => {
    const b = queueRef.current[i];
    const now = Date.now();
    let c = captionClock(b?.duration_ms ?? 0, atMs, rateRef.current);
    if (run && readable(b)) c = clockPlay(c, now);
    clockRef.current = c;
    indexRef.current = i;
    readRef.current = { ms: 0, last: clockTime(c, now) };
    setIndex(i);
    setClockMs(clockTime(c, now));
    setClockPlaying(clockRunning(c));
    setEnded(false);
  }, []);

  const quietPlay = useCallback(() => {
    intentRef.current = true;
    if (!readable(queueRef.current[indexRef.current])) return;
    const now = Date.now();
    clockRef.current = clockPlay(clockRef.current, now);
    readRef.current.last = clockTime(clockRef.current, now);
    setClockMs(readRef.current.last);
    setClockPlaying(true);
    setEnded(false);
  }, []);

  const quietPause = useCallback(() => {
    clockRef.current = clockPause(clockRef.current, Date.now());
    setClockPlaying(false);
  }, []);

  const quietSeek = useCallback((ms: number) => {
    const now = Date.now();
    clockRef.current = clockSeek(clockRef.current, ms, now);
    readRef.current.last = clockTime(clockRef.current, now);
    setClockMs(readRef.current.last);
    setEnded(false);
  }, []);

  // The clock's tick: move the captions, count the reading, stop at the end (no auto-advance).
  useEffect(() => {
    if (!quiet || !clockPlaying) return;
    const t = setInterval(() => {
      const now = Date.now();
      const ms = clockTime(clockRef.current, now);
      const d = ms - readRef.current.last;
      if (d > 0 && d < 2000) readRef.current.ms += d;
      readRef.current.last = ms;
      setClockMs(ms);
      if (clockEnded(clockRef.current, now)) {
        clockRef.current = clockPause(clockRef.current, now);
        intentRef.current = false;
        setClockPlaying(false);
        setEnded(true);
        reportRead(indexRef.current);
      }
    }, 100);
    return () => clearInterval(t);
  }, [quiet, clockPlaying, reportRead]);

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
    if (quietRef.current) return;
    const i = status.currentIndex ?? 0;
    const ms = (status.currentTime ?? 0) * 1000;
    const prev = maxPosRef.current.get(i) ?? 0;
    if (ms > prev) maxPosRef.current.set(i, ms);
  }, [status.currentIndex, status.currentTime]);

  const reportListen = useCallback((i: number) => {
    const b = queueRef.current[i];
    const furthest = maxPosRef.current.get(i) ?? 0;
    maxPosRef.current.delete(i);
    if (!b) return;
    // Sound came on part-way through: what was read before that is a read, not part of the listen.
    const unmutedAt = unmutedAtRef.current.get(b.id);
    unmutedAtRef.current.delete(b.id);
    const heard = unmutedAt ? heardOutcome(heardSince(furthest, unmutedAt, b.duration_ms), b.duration_ms) : null;
    const listened = heard ? heard.listened_ms : furthest;
    if (listened < 1500) return;
    const replay = heardRef.current.has(b.id);
    heardRef.current.add(b.id);
    const completed = heard ? heard.completed : isCompletedListen(listened, b.duration_ms);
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
      // Sound off: the playlist is empty and the clock decides which pod is current.
      if (quietRef.current) return;
      if (expectIndexRef.current !== null) {
        if (currentIndex !== expectIndexRef.current) return;
        expectIndexRef.current = null;
      }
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
    if (quietRef.current) return;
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
    if (keyRef.current) {
      if (quietRef.current) reportRead(indexRef.current);
      else reportListen(playlist.currentIndex);
    }
    keyRef.current = key;
    sourceRef.current = opts.source ?? 'feed';
    queueRef.current = items;
    maxPosRef.current.clear();
    unmutedAtRef.current.clear();
    lastAnnouncedRef.current = null;
    expectIndexRef.current = null;
    handoverRef.current = null;
    setHandover(null);
    setQueueKey(key);
    setQueueState(items);
    setCaptionQueue(!!opts.captions);
    intentRef.current = autoplay;
    playlist.clear();
    const start = Math.max(0, Math.min(startIndex, items.length - 1));
    if (opts.captions && !soundRef.current) {
      // Sound off: nothing is loaded. The captions run on a clock until someone taps for sound.
      quietRef.current = true;
      setQuiet(true);
      quietStart(start, 0, autoplay);
      return;
    }
    quietRef.current = false;
    setQuiet(false);
    setEnded(false);
    for (const b of items) playlist.add(audioSourceFor(b.audio_url));
    setIndex(start);
    if (items.length === 0) return;
    if (start > 0) playlist.skipTo(start);
    playlist.playbackRate = rate;
    if (autoplay) {
      activateLockScreen(items[start]);
      playlist.play();
      announce(start);
    }
  }, [playlist, rate, reportListen, reportRead, quietStart, activateLockScreen, announce]);

  const append = useCallback<PlayerControls['append']>((key, items) => {
    if (key !== keyRef.current) return;
    const known = new Set(queueRef.current.map((b) => b.id));
    const fresh = items.filter((b) => !known.has(b.id) && !!b.audio_url);
    if (!fresh.length) return;
    queueRef.current = [...queueRef.current, ...fresh];
    setQueueState(queueRef.current);
    if (quietRef.current) return;
    for (const b of fresh) playlist.add(audioSourceFor(b.audio_url));
  }, [playlist]);

  const sync = useCallback<PlayerControls['sync']>((key, all) => {
    if (key !== keyRef.current) return;
    const prev = queueRef.current;
    const next = all.filter((b) => !!b.audio_url);
    if (quietRef.current) {
      // Sound off: there's no playlist to rebuild, only which pod the clock is on.
      const cur = prev[indexRef.current];
      const at = next.length && cur ? next.findIndex((b) => b.id === cur.id) : -1;
      if (at < 0) reportRead(indexRef.current);
      queueRef.current = next;
      setQueueState(next);
      if (next.length === 0) {
        clockRef.current = captionClock(0);
        indexRef.current = 0;
        setIndex(0);
        setClockMs(0);
        setClockPlaying(false);
        setEnded(false);
      } else if (at >= 0) {
        indexRef.current = at;
        setIndex(at);
      } else {
        // The pod being read was dropped (its author was just blocked): on to what took its place.
        quietStart(Math.min(indexRef.current, next.length - 1), 0, intentRef.current);
      }
      return;
    }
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
  }, [playlist, setQueue, reportListen, reportRead, quietStart, activateLockScreen, announce]);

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
    quietRef.current = false;
    clockRef.current = captionClock(0);
    indexRef.current = 0;
    readRef.current = { ms: 0, last: 0 };
    intentRef.current = false;
    expectIndexRef.current = null;
    handoverRef.current = null;
    setHandover(null);
    setQuiet(false);
    setCaptionQueue(false);
    setClockPlaying(false);
    setClockMs(0);
    setEnded(false);
    maxPosRef.current.clear();
    unmutedAtRef.current.clear();
    heardRef.current.clear();
    lastAnnouncedRef.current = null;
    setQueueKey(null);
    setQueueState([]);
    setIndex(0);
  }, [playlist]);

  const skipTo = useCallback((i: number) => {
    if (i < 0 || i >= queueRef.current.length || i === curIndex()) return;
    hush();
    intentRef.current = true;
    if (quietRef.current) {
      reportRead(indexRef.current);
      quietStart(i, 0, true);
      return;
    }
    handoverRef.current = null;
    setHandover(null);
    playlist.skipTo(i);
    activateLockScreen(queueRef.current[i]);
    playlist.play();
  }, [playlist, curIndex, reportRead, quietStart, activateLockScreen]);

  // Sound switched on or off (a tap, hands-free mode, a voice command, a screen reader, or the
  // saved choice arriving from storage): hand the current pod from the clock to the audio, or back.
  const wantQuiet = captionQueue && !decision.sound;
  useEffect(() => {
    if (wantQuiet === quietRef.current) return;
    const items = queueRef.current;
    if (!keyRef.current || items.length === 0) {
      quietRef.current = wantQuiet;
      setQuiet(wantQuiet);
      return;
    }
    if (!wantQuiet) {
      // Sound on: load the audio now and start it where the captions were.
      const now = Date.now();
      const i = indexRef.current;
      const b = items[i];
      const at = clockTime(clockRef.current, now);
      const go = tappedRef.current || intentRef.current || clockRunning(clockRef.current);
      tappedRef.current = false;
      reportRead(i);
      clockRef.current = clockPause(clockRef.current, now);
      setClockPlaying(false);
      setEnded(false);
      quietRef.current = false;
      setQuiet(false);
      maxPosRef.current.clear();
      playlist.clear();
      for (const it of items) playlist.add(audioSourceFor(it.audio_url));
      expectIndexRef.current = i;
      setTimeout(() => { if (expectIndexRef.current === i) expectIndexRef.current = null; }, 2000);
      if (i > 0) playlist.skipTo(i);
      else expectIndexRef.current = null;
      playlist.playbackRate = rateRef.current;
      // A pod read to its end starts over; otherwise the audio picks up mid-sentence.
      const from = b && at < b.duration_ms - 300 ? at : 0;
      if (go) intentRef.current = true;
      unmutedAtRef.current.clear();
      if (b && from > 0) unmutedAtRef.current.set(b.id, from);
      if (from > 0) {
        // The seek only sticks once the file has loaded, so it (and play) wait for that: see below.
        handoverRef.current = { ms: from, index: i, play: go, seeked: false, again: false };
        setHandover(from);
      } else if (go) {
        activateLockScreen(b);
        playlist.play();
        announce(i);
      }
      return;
    }
    // Sound off: let the audio go (nothing stays loaded) and carry on with the clock from here.
    const i = Math.max(0, Math.min(playlist.currentIndex, items.length - 1));
    const at = handoverRef.current?.ms ?? playlist.currentTime * 1000;
    const was = playlist.playing;
    reportListen(i);
    hush();
    playlist.pause();
    playlist.clear();
    if (lockScreenRef.current) {
      playlist.clearLockScreenControls();
      lockScreenRef.current = false;
    }
    expectIndexRef.current = null;
    handoverRef.current = null;
    setHandover(null);
    quietRef.current = true;
    setQuiet(true);
    quietStart(i, at, was);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantQuiet]);

  // After the sound comes on: once the audio has loaded, move it to where the captions were and
  // start it there. Until it has caught up, the captions hold their place.
  const startHandover = useCallback(() => {
    const h = handoverRef.current;
    if (!h || h.seeked || quietRef.current) return;
    h.seeked = true;
    playlist.seekTo(h.ms / 1000);
    if (h.play) {
      activateLockScreen(queueRef.current[h.index]);
      playlist.play();
      announce(h.index);
    }
  }, [playlist, activateLockScreen, announce]);
  useEffect(() => {
    const h = handoverRef.current;
    if (!h || quietRef.current) return;
    if (!h.seeked) {
      if (status.isLoaded && status.currentIndex === h.index) startHandover();
    } else if ((status.currentTime ?? 0) * 1000 >= h.ms - 400) {
      handoverRef.current = null;
      setHandover(null);
    } else if (!h.again && status.isLoaded && status.playing && status.currentIndex === h.index) {
      // It started from the top: the first seek came before the file was ready. Ask once more.
      h.again = true;
      playlist.seekTo(h.ms / 1000);
    }
  }, [status.isLoaded, status.playing, status.currentTime, status.currentIndex, startHandover, playlist]);
  useEffect(() => {
    if (handover === null) return;
    // Don't wait for ever on a slow load: start anyway, and stop holding the captions' place.
    const start = setTimeout(startHandover, 400);
    const drop = setTimeout(() => { handoverRef.current = null; setHandover(null); }, 5000);
    return () => { clearTimeout(start); clearTimeout(drop); };
  }, [handover, startHandover]);

  // The caption size was switched off (or a pod has no captions) while reading: it waits.
  useEffect(() => {
    if (quietRef.current && captionSize === 'off' && clockRunning(clockRef.current)) quietPause();
  }, [captionSize, quietPause]);

  /** Scrubbed back to before the sound came on: what's heard from there counts too. */
  const heardFrom = useCallback((ms: number) => {
    const b = queueRef.current[playlist.currentIndex];
    const at = b ? unmutedAtRef.current.get(b.id) : undefined;
    if (b && at !== undefined && ms < at) unmutedAtRef.current.set(b.id, Math.max(0, ms));
  }, [playlist]);

  const controls = useMemo<PlayerControls>(() => ({
    setQueue,
    append,
    sync,
    reset,
    skipTo,
    next: () => skipTo(curIndex() + 1),
    previous: () => {
      // Like every audio app: "previous" restarts the current blurb if you're > 3s in.
      if (quietRef.current) {
        if (clockTime(clockRef.current, Date.now()) > 3000) quietSeek(0);
        else skipTo(indexRef.current - 1);
        return;
      }
      if (playlist.currentTime > 3) playlist.seekTo(0);
      else skipTo(playlist.currentIndex - 1);
    },
    play: () => {
      if (quietRef.current) return quietPlay();
      intentRef.current = true;
      activateLockScreen(queueRef.current[playlist.currentIndex]);
      if (status.didJustFinish || (playlist.duration > 0 && playlist.currentTime >= playlist.duration - 0.2)) playlist.seekTo(0);
      playlist.play();
    },
    pause: () => {
      hush();
      intentRef.current = false;
      if (quietRef.current) return quietPause();
      if (handoverRef.current) handoverRef.current.play = false;
      playlist.pause();
    },
    toggle: () => {
      if (quietRef.current) {
        if (clockRunning(clockRef.current)) { intentRef.current = false; quietPause(); } else quietPlay();
        return;
      }
      if (playlist.playing) {
        hush();
        intentRef.current = false;
        playlist.pause();
      } else {
        intentRef.current = true;
        activateLockScreen(queueRef.current[playlist.currentIndex]);
        playlist.play();
      }
    },
    replay: () => {
      if (quietRef.current) {
        quietSeek(0);
        quietPlay();
        return;
      }
      intentRef.current = true;
      heardFrom(0);
      playlist.seekTo(0);
      playlist.play();
    },
    seek: (ms: number) => {
      if (quietRef.current) return quietSeek(ms);
      handoverRef.current = null;
      setHandover(null);
      heardFrom(ms);
      playlist.seekTo(Math.max(0, ms / 1000));
    },
    setRate: (r: number) => {
      setRateState(r);
      playlist.playbackRate = r;
      clockRef.current = clockSetRate(clockRef.current, r, Date.now());
    },
    boost: (on: boolean) => {
      const r = on ? Math.max(HOLD_RATE, rateRef.current) : rateRef.current;
      playlist.playbackRate = r;
      clockRef.current = clockSetRate(clockRef.current, r, Date.now());
    },
    stop: () => {
      hush();
      intentRef.current = false;
      if (quietRef.current) quietPause();
      playlist.pause();
      if (lockScreenRef.current) {
        playlist.clearLockScreenControls();
        lockScreenRef.current = false;
      }
    },
    setHandsFree,
    handsFree,
    setSound: (on: boolean) => {
      // Audio-first (hands-free, narrator, voice, screen reader) has nothing to choose or remember.
      const pref = nextSoundPref(soundCtxRef.current, on);
      if (!pref) return;
      tappedRef.current = on;
      rememberSound(pref);
    },
    voiceLed: () => setVoiceLed(true),
  }), [setQueue, append, sync, reset, skipTo, curIndex, quietPlay, quietPause, quietSeek, heardFrom, playlist, activateLockScreen, status.didJustFinish, handsFree, rememberSound]);

  const current = queue[index] ?? null;
  const state = useMemo<PlayerState>(() => ({
    queueKey,
    queue,
    index,
    current,
    // While the audio is being brought to the captions' place it counts as playing (no pause flash).
    playing: quiet ? clockPlaying : status.playing || (handover !== null && !!handoverRef.current?.play),
    buffering: quiet ? false : status.isBuffering,
    positionMs: quiet ? clockMs : handover ?? (status.currentTime ?? 0) * 1000,
    durationMs: !quiet && status.duration > 0 ? status.duration * 1000 : current?.duration_ms ?? 0,
    rate,
    narrating,
    silent: quiet,
    ended: quiet && ended,
    audioFirst: decision.audioFirst,
  }), [queueKey, queue, index, current, quiet, clockPlaying, clockMs, ended, handover, decision.audioFirst, status.playing, status.isBuffering, status.currentTime, status.duration, rate, narrating]);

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

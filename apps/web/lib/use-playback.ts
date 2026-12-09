'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { clientIsDemo } from './client-data';

export interface PlaybackState {
  playing: boolean;
  timeMs: number;
  durationMs: number;
  /** True when the audio file couldn't load and we're running a silent clock instead. */
  simulated: boolean;
  /** The audio couldn't load (outside the demo, where there's no silent stand-in). */
  failed: boolean;
  src: string | null;
}

// ------------------------------------------------------------------ audio focus
/** Anything that makes sound on the page: a player, or the recorder (which owns the mic). */
export interface AudioOwner { pause: () => void }
let focus: AudioOwner | null = null;

/** Only one thing plays at a time: taking the focus pauses whoever had it. */
export function claimAudioFocus(owner: AudioOwner) {
  if (focus && focus !== owner) {
    const prev = focus;
    focus = owner;
    prev.pause();
    return;
  }
  focus = owner;
}

export function releaseAudioFocus(owner: AudioOwner) {
  if (focus === owner) focus = null;
}

/**
 * One <audio> element per player plus a frame-accurate clock for captions and the
 * waveform. If a file can't be played (e.g. demo audio not generated yet) it falls back to
 * a silent clock so captions and the scrubber still work.
 */
/**
 * `simulate`: when audio is missing or won't load, run a silent clock so the experience carries on.
 * Only the demo (placeholder media) does this by default; for real pods a failure is a failure.
 */
export function usePlayback(opts: {
  onEnded?: () => void;
  /** The browser refused to start sound without a tap (autoplay rules). */
  onBlocked?: () => void;
  rate?: number;
  simulate?: boolean;
} = {}) {
  const simulate = opts.simulate ?? clientIsDemo;
  const simulateRef = useRef(simulate);
  simulateRef.current = simulate;
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const onEnded = useRef(opts.onEnded);
  onEnded.current = opts.onEnded;
  const onBlocked = useRef(opts.onBlocked);
  onBlocked.current = opts.onBlocked;
  const rate = useRef(opts.rate ?? 1);
  const sim = useRef<{ on: boolean; base: number; startedAt: number | null }>({ on: false, base: 0, startedAt: null });
  const raf = useRef<number | null>(null);
  const [state, setState] = useState<PlaybackState>({ playing: false, timeMs: 0, durationMs: 0, simulated: false, failed: false, src: null });
  const stateRef = useRef(state);
  stateRef.current = state;
  // Filled in below, once pause() exists; the owner object itself never changes.
  const pauseRef = useRef<() => void>(() => undefined);
  const owner = useRef<AudioOwner>({ pause: () => pauseRef.current() });

  const simTime = useCallback(() => {
    const s = sim.current;
    return s.base + (s.startedAt !== null ? (performance.now() - s.startedAt) * rate.current : 0);
  }, []);

  const stopLoop = () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
  };

  const loop = useCallback(() => {
    const a = audioRef.current;
    if (sim.current.on) {
      const t = simTime();
      const d = stateRef.current.durationMs;
      if (d > 0 && t >= d) {
        sim.current = { on: true, base: d, startedAt: null };
        setState((s) => ({ ...s, timeMs: d, playing: false }));
        stopLoop();
        onEnded.current?.();
        return;
      }
      setState((s) => ({ ...s, timeMs: t }));
    } else if (a) {
      const d = Number.isFinite(a.duration) && a.duration > 0 ? a.duration * 1000 : stateRef.current.durationMs;
      setState((s) => ({ ...s, timeMs: a.currentTime * 1000, durationMs: d }));
    }
    raf.current = requestAnimationFrame(loop);
  }, [simTime]);

  const startLoop = useCallback(() => {
    stopLoop();
    raf.current = requestAnimationFrame(loop);
  }, [loop]);

  const startSimulated = useCallback(() => {
    claimAudioFocus(owner.current);
    sim.current = { on: true, base: sim.current.on ? simTime() : 0, startedAt: performance.now() };
    setState((s) => ({ ...s, simulated: true, playing: true }));
    startLoop();
  }, [simTime, startLoop]);

  useEffect(() => {
    const a = new Audio();
    a.preload = 'auto';
    audioRef.current = a;
    const onPlay = () => { claimAudioFocus(owner.current); setState((s) => ({ ...s, playing: true })); startLoop(); };
    const onPause = () => { setState((s) => ({ ...s, playing: false, timeMs: a.currentTime * 1000 })); stopLoop(); };
    const onEnd = () => { setState((s) => ({ ...s, playing: false })); stopLoop(); onEnded.current?.(); };
    const onError = () => {
      if (!a.src) return;
      a.removeAttribute('src');
      if (!simulateRef.current) {
        stopLoop();
        setState((s) => ({ ...s, playing: false, failed: true }));
        return;
      }
      // Demo: missing/unplayable file → keep the experience going with a silent clock.
      startSimulated();
    };
    a.addEventListener('play', onPlay);
    a.addEventListener('pause', onPause);
    a.addEventListener('ended', onEnd);
    a.addEventListener('error', onError);
    const me = owner.current;
    return () => {
      releaseAudioFocus(me);
      a.pause();
      a.removeEventListener('play', onPlay);
      a.removeEventListener('pause', onPause);
      a.removeEventListener('ended', onEnd);
      a.removeEventListener('error', onError);
      stopLoop();
    };
  }, [startLoop, startSimulated]);

  /** `startMs`: begin part-way in (picking up where you left off); from the start otherwise. */
  const load = useCallback((src: string | null, durationMs: number, autoplay: boolean, startMs = 0) => {
    const a = audioRef.current;
    if (!a) return;
    stopLoop();
    a.pause();
    const from = Math.max(0, Math.min(startMs, durationMs || startMs));
    sim.current = { on: false, base: 0, startedAt: null };
    setState({ playing: false, timeMs: from, durationMs, simulated: false, failed: false, src });
    if (!src && !simulateRef.current) {
      setState((s) => ({ ...s, failed: true }));
      return;
    }
    if (!src) {
      sim.current = { on: true, base: from, startedAt: null };
      setState((s) => ({ ...s, simulated: true }));
      if (autoplay) startSimulated();
      return;
    }
    a.src = src;
    a.playbackRate = rate.current;
    // Before the file's metadata is in, this sets where playback will start. Some browsers ignore
    // it that early, so it's set again once the length is known.
    try { a.currentTime = from / 1000; } catch { /* set on loadedmetadata below */ }
    if (from > 0) {
      const want = a.src;
      a.addEventListener('loadedmetadata', () => {
        if (a.src === want && Math.abs(a.currentTime * 1000 - from) > 500) a.currentTime = from / 1000;
      }, { once: true });
    }
    if (autoplay) claimAudioFocus(owner.current);
    if (autoplay) a.play().catch((e: Error) => {
      if (e.name === 'AbortError') return;
      setState((s) => ({ ...s, playing: false }));
      if (e.name === 'NotAllowedError') onBlocked.current?.();
    });
  }, [startSimulated]);

  const play = useCallback(() => {
    if (sim.current.on) return startSimulated();
    // After a failed load, Play tries the file again.
    const st = stateRef.current;
    if (st.failed && st.src) return load(st.src, st.durationMs, true);
    claimAudioFocus(owner.current);
    audioRef.current?.play().catch(() => {});
  }, [startSimulated, load]);

  const pause = useCallback(() => {
    if (sim.current.on) {
      sim.current = { on: true, base: simTime(), startedAt: null };
      setState((s) => ({ ...s, playing: false }));
      stopLoop();
      return;
    }
    audioRef.current?.pause();
  }, [simTime]);

  pauseRef.current = pause;

  const toggle = useCallback(() => {
    if (stateRef.current.playing) pause();
    else play();
  }, [pause, play]);

  const seek = useCallback((ms: number) => {
    const t = Math.max(0, Math.min(ms, stateRef.current.durationMs || ms));
    if (sim.current.on) {
      sim.current = { on: true, base: t, startedAt: sim.current.startedAt !== null ? performance.now() : null };
      setState((s) => ({ ...s, timeMs: t }));
      return;
    }
    const a = audioRef.current;
    if (a) a.currentTime = t / 1000;
    setState((s) => ({ ...s, timeMs: t }));
  }, []);

  const setRate = useCallback((r: number) => {
    if (sim.current.on && sim.current.startedAt !== null) sim.current = { on: true, base: simTime(), startedAt: performance.now() };
    rate.current = r;
    if (audioRef.current) audioRef.current.playbackRate = r;
  }, [simTime]);

  return { state, load, play, pause, toggle, seek, setRate };
}

const elementOwners = new WeakMap<HTMLMediaElement, AudioOwner>();
/** For a plain <audio controls> (a take to listen back to): `onPlay={focusOnPlay}`. */
export function focusOnPlay(e: { currentTarget: HTMLMediaElement }) {
  const el = e.currentTarget;
  let o = elementOwners.get(el);
  if (!o) { o = { pause: () => el.pause() }; elementOwners.set(el, o); }
  claimAudioFocus(o);
}

'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { clientIsDemo } from './client-data';

export interface PlaybackState {
  playing: boolean;
  timeMs: number;
  durationMs: number;
  /** True when the audio file couldn't load and we're running a silent clock instead. */
  simulated: boolean;
  /**
   * Sound is off by choice: captions run on a clock and the audio file isn't fetched at all.
   * `setSound(true)` starts the audio at the clock's position.
   */
  silent: boolean;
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
  const [state, setState] = useState<PlaybackState>({ playing: false, timeMs: 0, durationMs: 0, simulated: false, silent: false, failed: false, src: null });
  const stateRef = useRef(state);
  stateRef.current = state;
  // Filled in below, once pause() exists; the owner object itself never changes.
  const pauseRef = useRef<() => void>(() => undefined);
  const playRef = useRef<() => void>(() => undefined);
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
    const d = stateRef.current.durationMs;
    let base = sim.current.on ? simTime() : 0;
    // Play on a finished pod starts it over.
    if (d > 0 && base >= d) base = 0;
    sim.current = { on: true, base, startedAt: performance.now() };
    // A clock by choice (sound off) isn't a failed load: `simulated` stays for the demo's stand-in.
    setState((s) => ({ ...s, simulated: s.silent ? s.simulated : true, playing: true, timeMs: base }));
    startLoop();
  }, [simTime, startLoop]);

  /** Stop the element fetching or holding a file (sound off means no audio is downloaded). */
  const dropAudio = (a: HTMLAudioElement) => {
    a.pause();
    if (a.getAttribute('src') !== null) {
      a.removeAttribute('src');
      try { a.load(); } catch { /* nothing loaded */ }
    }
  };

  useEffect(() => {
    const a = new Audio();
    a.preload = 'auto';
    audioRef.current = a;
    // While the clock is in charge (sound off, or the demo's stand-in) the element's late events
    // (the pause from switching the sound off, say) mustn't stop it.
    const onPlay = () => { if (sim.current.on) return; claimAudioFocus(owner.current); setState((s) => ({ ...s, playing: true })); startLoop(); };
    const onPause = () => { if (sim.current.on) return; setState((s) => ({ ...s, playing: false, timeMs: a.currentTime * 1000 })); stopLoop(); };
    const onEnd = () => { if (sim.current.on) return; setState((s) => ({ ...s, playing: false })); stopLoop(); onEnded.current?.(); };
    const onError = () => {
      if (!a.src || sim.current.on) return;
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

  /** Start the audio element on `src` at `from`, playing. Rejections are reported, not thrown. */
  const startAudio = useCallback((a: HTMLAudioElement, src: string, from: number, autoplay: boolean, onRefused?: () => void) => {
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
      if (e.name === 'NotAllowedError') { onRefused?.(); onBlocked.current?.(); }
    });
  }, []);

  /** Sound was refused or switched off: let the audio go and run the clock from `t`, moving. */
  const toClock = useCallback((a: HTMLAudioElement, t: number) => {
    dropAudio(a);
    sim.current = { on: true, base: t, startedAt: null };
    stateRef.current = { ...stateRef.current, silent: true, simulated: false, failed: false, playing: false, timeMs: t };
    setState((s) => ({ ...s, silent: true, simulated: false, failed: false, playing: false, timeMs: t }));
    startSimulated();
  }, [startSimulated]);

  /**
   * `startMs`: begin part-way in (picking up where you left off); from the start otherwise.
   * `silent`: sound off. Nothing is fetched; a clock moves the captions and the scrubber.
   */
  const load = useCallback((src: string | null, durationMs: number, autoplay: boolean, startMs = 0, opts: { silent?: boolean; silentIfBlocked?: boolean } = {}) => {
    const a = audioRef.current;
    if (!a) return;
    stopLoop();
    const from = Math.max(0, Math.min(startMs, durationMs || startMs));
    if (opts.silent) {
      dropAudio(a);
      sim.current = { on: true, base: from, startedAt: null };
      setState({ playing: false, timeMs: from, durationMs, simulated: false, silent: true, failed: false, src });
      if (autoplay) startSimulated();
      return;
    }
    a.pause();
    sim.current = { on: false, base: 0, startedAt: null };
    setState({ playing: false, timeMs: from, durationMs, simulated: false, silent: false, failed: false, src });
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
    // `silentIfBlocked`: if the browser won't start sound yet, carry on with the captions alone.
    startAudio(a, src, from, autoplay, opts.silentIfBlocked ? () => toClock(a, from) : undefined);
  }, [startSimulated, startAudio, toClock]);

  /**
   * Turn the sound on or off for what's loaded, keeping its place.
   *  - on: the audio is fetched now and starts where the captions were. If the browser refuses
   *    (no tap yet), the clock carries on silently and `onBlocked` is called.
   *  - off: the audio stops and is let go; the clock takes over from the same spot.
   * `autoplay`: play afterwards; by default it keeps doing what it was doing.
   */
  const setSound = useCallback((on: boolean, autoplay?: boolean) => {
    const a = audioRef.current;
    const st = stateRef.current;
    if (!a) return;
    if (on) {
      if (!st.silent) { if (autoplay && !st.playing) playRef.current(); return; }
      const d = st.durationMs;
      const wasRunning = sim.current.startedAt !== null;
      const go = autoplay ?? wasRunning;
      let t = simTime();
      if (d > 0 && t >= d) t = go ? 0 : d;
      stopLoop();
      if (!st.src) {
        // No file to play (the demo before its audio is built): the stand-in clock, or a failure.
        if (!simulateRef.current) {
          sim.current = { on: false, base: 0, startedAt: null };
          setState((s) => ({ ...s, silent: false, playing: false, failed: true, timeMs: t }));
          return;
        }
        sim.current = { on: true, base: t, startedAt: null };
        setState((s) => ({ ...s, silent: false, simulated: true, playing: false, timeMs: t }));
        if (go) startSimulated();
        return;
      }
      sim.current = { on: false, base: 0, startedAt: null };
      stateRef.current = { ...st, silent: false, simulated: false, failed: false, playing: false, timeMs: t };
      setState((s) => ({ ...s, silent: false, simulated: false, failed: false, playing: false, timeMs: t }));
      // Refused: back to the clock, still moving, from the same spot.
      startAudio(a, st.src, t, go, () => toClock(a, t));
      return;
    }
    if (st.silent) { if (autoplay && !st.playing) playRef.current(); return; }
    const go = autoplay ?? st.playing;
    const t = sim.current.on ? simTime() : (a.getAttribute('src') !== null ? a.currentTime * 1000 : st.timeMs);
    stopLoop();
    sim.current = { on: true, base: t, startedAt: null };
    dropAudio(a);
    stateRef.current = { ...st, silent: true, simulated: false, failed: false, playing: false, timeMs: t };
    setState((s) => ({ ...s, silent: true, simulated: false, failed: false, playing: false, timeMs: t }));
    if (go) startSimulated();
  }, [simTime, startSimulated, startAudio, toClock]);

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
  playRef.current = play;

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

  return { state, load, play, pause, toggle, seek, setRate, setSound };
}

const elementOwners = new WeakMap<HTMLMediaElement, AudioOwner>();
/** For a plain <audio controls> (a take to listen back to): `onPlay={focusOnPlay}`. */
export function focusOnPlay(e: { currentTarget: HTMLMediaElement }) {
  const el = e.currentTarget;
  let o = elementOwners.get(el);
  if (!o) { o = { pause: () => el.pause() }; elementOwners.set(el, o); }
  claimAudioFocus(o);
}

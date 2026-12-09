'use client';
/**
 * The microphone half of recording, shared by /record and voice replies: ask for the mic, record
 * with MediaRecorder, drive a level meter and a clock, stop at the length cap (and, if asked, after
 * a stretch of silence), and hand back a take to listen to and post.
 */
import { MIN_BLURB_MS } from '@poddn/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { appendDraftChunk, beginDraft, clearDraft, updateDraft } from './drafts';
import { claimAudioFocus, releaseAudioFocus, type AudioOwner } from './use-playback';
import { durationProblem, micError, pickMimeType } from './recording';

export interface Take { blob: Blob; url: string; mime: string; durationMs: number; id: string }
export type RecorderState = 'idle' | 'requesting' | 'recording';

/** Level (0–1, see the meter below) under which the room counts as quiet. */
export const SILENCE_LEVEL = 0.06;

export function canRecord(): boolean {
  return typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';
}

/**
 * True when a hands-free recording should stop by itself: past the minimum length, and quiet for
 * `silenceMs`. Pure, so it's unit-tested.
 */
export function silenceReached(elapsedMs: number, quietForMs: number, silenceMs: number): boolean {
  return elapsedMs >= MIN_BLURB_MS && quietForMs >= silenceMs;
}

/**
 * `draftOwner`: keep the take in this browser as it's recorded, as a draft belonging to this
 * account (lib/drafts.ts), so closing the page never loses it. /record only; replies don't.
 */
export function useRecorder({ maxMs, onTake, draftOwner = null }: { maxMs: number; onTake?: (take: Take) => void; draftOwner?: string | null }) {
  const [state, setState] = useState<RecorderState>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [take, setTakeState] = useState<Take | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rec = useRef<MediaRecorder | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const raf = useRef<number | null>(null);
  const capTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAt = useRef(0);
  const alive = useRef(true);
  const onTakeRef = useRef(onTake);
  onTakeRef.current = onTake;
  // Recording takes the audio focus with nothing to pause on our side: whatever is playing stops.
  const owner = useRef<AudioOwner>({ pause: () => undefined });

  const setTake = useCallback((next: Take | null) => {
    setTakeState((cur) => {
      if (cur && cur !== next) URL.revokeObjectURL(cur.url);
      return next;
    });
  }, []);

  const releaseMic = useCallback(() => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
    if (capTimer.current !== null) clearTimeout(capTimer.current);
    capTimer.current = null;
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    void audioCtx.current?.close().catch(() => undefined);
    audioCtx.current = null;
    releaseAudioFocus(owner.current);
    if (alive.current) setLevel(0);
  }, []);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (rec.current && rec.current.state !== 'inactive') {
        rec.current.onstop = null;
        rec.current.stop();
      }
      releaseMic();
      setTakeState((cur) => { if (cur) URL.revokeObjectURL(cur.url); return null; });
    };
  }, [releaseMic]);

  const stop = useCallback(() => {
    if (rec.current && rec.current.state !== 'inactive') rec.current.stop();
  }, []);

  /** `silenceStopMs`: stop by itself after this much quiet (hands-free); off by default. */
  const start = useCallback(async (opts: { silenceStopMs?: number } = {}) => {
    setError(null);
    if (!canRecord()) {
      setError('This browser can’t record audio. Try Chrome, Safari, Edge or Firefox.');
      return false;
    }
    setTake(null);
    setState('requesting');
    claimAudioFocus(owner.current);
    let s: MediaStream;
    try {
      s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      releaseAudioFocus(owner.current);
      if (alive.current) { setError(micError(e)); setState('idle'); }
      return false;
    }
    // Closed (unmounted) while the browser was asking: let go of the mic straight away.
    if (!alive.current) { s.getTracks().forEach((t) => t.stop()); releaseAudioFocus(owner.current); return false; }
    stream.current = s;
    const mime = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    let r: MediaRecorder;
    try {
      r = new MediaRecorder(s, mime ? { mimeType: mime, audioBitsPerSecond: 96_000 } : undefined);
    } catch {
      releaseMic();
      setError('This browser can’t record audio. Try Chrome, Safari, Edge or Firefox.');
      setState('idle');
      return false;
    }
    const chunks: Blob[] = [];
    const id = crypto.randomUUID();
    const type0 = r.mimeType || mime || 'audio/webm';
    const draftUid = draftOwner;
    if (draftUid) void beginDraft({ id, uid: draftUid, mime: type0 });
    r.ondataavailable = (e) => {
      if (!e.data.size) return;
      chunks.push(e.data);
      if (draftUid) void appendDraftChunk(id, chunks.length - 1, e.data, Math.min(performance.now() - startedAt.current, maxMs));
    };
    r.onstop = () => {
      const durationMs = performance.now() - startedAt.current;
      releaseMic();
      rec.current = null;
      if (!alive.current) return;
      setState('idle');
      const type = r.mimeType || mime || 'audio/webm';
      // Stopping at the cap can land a few ms past it (or later, in a background tab): that's a
      // full-length take, not a too-long one, so it's kept at the cap.
      const kept = Math.min(durationMs, maxMs);
      const problem = durationProblem(kept, maxMs);
      if (problem) { setError(problem); setElapsed(0); if (draftUid) void clearDraft(); return; }
      if (draftUid) void updateDraft(id, { status: 'take', durationMs: kept, mime: type });
      const blob = new Blob(chunks, { type });
      const t: Take = { blob, url: URL.createObjectURL(blob), mime: type, durationMs: kept, id };
      setTake(t);
      onTakeRef.current?.(t);
    };
    rec.current = r;

    // Live level for the ring around the button, the clock, the length cap and the silence stop.
    let quietSince = performance.now();
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(s).connect(analyser);
      audioCtx.current = ctx;
      const buf = new Uint8Array(analyser.fftSize);
      const tick = () => {
        analyser.getByteTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += ((v - 128) / 128) ** 2;
        const lvl = Math.min(1, Math.sqrt(sum / buf.length) * 4);
        setLevel(lvl);
        const now = performance.now();
        if (lvl > SILENCE_LEVEL) quietSince = now;
        const ms = now - startedAt.current;
        setElapsed(ms);
        if (ms >= maxMs || (opts.silenceStopMs && silenceReached(ms, now - quietSince, opts.silenceStopMs))) stop();
        else raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
    } catch {
      // The meter is decoration, but the cap isn't: keep it without the analyser.
      const cap = () => {
        const ms = performance.now() - startedAt.current;
        setElapsed(ms);
        if (ms >= maxMs) stop();
        else raf.current = requestAnimationFrame(cap);
      };
      raf.current = requestAnimationFrame(cap);
    }

    startedAt.current = performance.now();
    setElapsed(0);
    // Animation frames pause in a background tab; the cap must hold anyway.
    capTimer.current = setTimeout(stop, maxMs);
    r.start(1000);
    setState('recording');
    return true;
  }, [maxMs, releaseMic, setTake, stop, draftOwner]);

  /** Put a saved take back (a draft from earlier), ready to listen to and post. */
  const restore = useCallback((t: Omit<Take, 'url'>) => {
    setError(null);
    setElapsed(0);
    setTake({ ...t, url: URL.createObjectURL(t.blob) });
  }, [setTake]);

  /** Throw the take away (Redo / Discard). */
  const discard = useCallback(() => {
    setTake(null);
    setElapsed(0);
    setError(null);
  }, [setTake]);

  return { state, elapsed, level, take, error, setError, start, stop, discard, restore };
}

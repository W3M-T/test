'use client';
import { resamplePeaks } from '@poddn/core';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { waveBarsFor } from '@/lib/audio';

/**
 * Seekable waveform. Draws as many bars as fit the space it's given (up to `bars`), so it
 * never spills out of its card on narrow phones.
 *
 * With `onSeek` it's the only control that moves time: tap to jump, or drag to scrub (it keeps the
 * pointer until release, so the drag can leave it). Pressing it never starts the pod's
 * hold-to-speed (see lib/use-hold-to-speed).
 */
export function Waveform({
  peaks, progress, bars = 56, onSeek, label = 'Seek',
}: { peaks: number[]; progress: number; bars?: number; onSeek?: (fraction: number) => void; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(bars);
  /** While scrubbing, the bars follow the finger at once; the audio seeks once per frame. */
  const [dragAt, setDragAt] = useState<number | null>(null);
  const frame = useRef<number | null>(null);
  const queued = useRef<number | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => setCount(waveBarsFor(el.clientWidth, bars));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [bars]);

  useEffect(() => () => { if (frame.current !== null) cancelAnimationFrame(frame.current); }, []);

  const data = resamplePeaks(peaks, count);
  const shown = dragAt ?? progress;
  const playedUntil = Math.floor(shown * count);
  const fractionAt = (clientX: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 ? Math.max(0, Math.min(1, (clientX - r.left) / r.width)) : 0;
  };
  const seekTo = (f: number) => {
    setDragAt(f);
    queued.current = f;
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      if (queued.current !== null) onSeek?.(queued.current);
    });
  };
  const finish = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    e.currentTarget.releasePointerCapture(e.pointerId);
    if (frame.current !== null) { cancelAnimationFrame(frame.current); frame.current = null; }
    if (queued.current !== null) onSeek?.(queued.current);
    queued.current = null;
    setDragAt(null);
  };
  return (
    <div
      ref={ref}
      className="wave"
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      tabIndex={onSeek ? 0 : -1}
      onPointerDown={onSeek ? (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        seekTo(fractionAt(e.clientX, e.currentTarget));
      } : undefined}
      onPointerMove={onSeek ? (e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) seekTo(fractionAt(e.clientX, e.currentTarget));
      } : undefined}
      onPointerUp={onSeek ? finish : undefined}
      onPointerCancel={onSeek ? finish : undefined}
      onKeyDown={onSeek ? (e) => {
        if (e.key === 'ArrowRight') { e.stopPropagation(); onSeek(Math.min(1, progress + 0.05)); }
        if (e.key === 'ArrowLeft') { e.stopPropagation(); onSeek(Math.max(0, progress - 0.05)); }
      } : undefined}
    >
      {data.map((p, i) => (
        <b key={i} className={i < playedUntil ? 'on' : undefined} style={{ height: `${Math.max(10, p * 100)}%` }} />
      ))}
    </div>
  );
}

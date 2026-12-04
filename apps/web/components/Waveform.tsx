'use client';
import { resamplePeaks } from '@poddn/core';
import { useEffect, useRef, useState } from 'react';
import { waveBarsFor } from '@/lib/audio';

/**
 * Seekable waveform. Draws as many bars as fit the space it's given (up to `bars`), so it
 * never spills out of its card on narrow phones.
 */
export function Waveform({
  peaks, progress, bars = 56, onSeek, label = 'Seek',
}: { peaks: number[]; progress: number; bars?: number; onSeek?: (fraction: number) => void; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [count, setCount] = useState(bars);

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

  const data = resamplePeaks(peaks, count);
  const playedUntil = Math.floor(progress * count);
  const seekFrom = (clientX: number, el: HTMLDivElement) => {
    const r = el.getBoundingClientRect();
    onSeek?.(Math.max(0, Math.min(1, (clientX - r.left) / r.width)));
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
      onPointerDown={onSeek ? (e) => seekFrom(e.clientX, e.currentTarget) : undefined}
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

import { getTopic, resamplePeaks } from '@poddn/core';
import type { CSSProperties } from 'react';
import { initials } from '@/lib/audio';
import { Logo } from './Icons';

export function topicHue(topic: string | null | undefined): number {
  return getTopic(topic)?.hue ?? 330;
}

/** Topic-tinted aurora: three slow, heavily blurred colour fields behind the glass. */
export function Aurora({ hue }: { hue: number }) {
  return (
    <div className="aurora" aria-hidden>
      <i style={{ background: `radial-gradient(circle, hsl(${hue} 90% 60%), transparent 65%)` }} />
      <i style={{ background: `radial-gradient(circle, hsl(${(hue + 50) % 360} 85% 55%), transparent 65%)` }} />
      <i style={{ background: `radial-gradient(circle, hsl(${(hue + 320) % 360} 90% 62%), transparent 65%)` }} />
    </div>
  );
}

export function avatarGradient(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return `linear-gradient(135deg, hsl(${h} 80% 62%), hsl(${(h + 40) % 360} 85% 48%))`;
}

export function Avatar({ name, seed, size = 40, anonymous }: { name: string; seed: string; size?: number; anonymous?: boolean }) {
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        background: anonymous ? 'linear-gradient(135deg, #3b2c6b, #241848)' : avatarGradient(seed),
      }}
      aria-hidden
    >
      {anonymous ? '?' : initials(name)}
    </span>
  );
}

/** The voice orb: concentric rings that breathe with the speaker's loudness. */
export function VoiceOrb({ amp, hue, label, size = 240, anonymous }: { amp: number; hue: number; label: string; size?: number; anonymous?: boolean }) {
  const style = { '--amp': amp.toFixed(3), '--orb': `${size}px` } as CSSProperties;
  return (
    <div className="orb" style={style} aria-hidden>
      <div className="ring" />
      <div className="ring" />
      <div className="ring" />
      <div
        className="core"
        style={{
          background: anonymous
            ? 'linear-gradient(135deg, #43327a, #241848)'
            : `linear-gradient(135deg, hsl(${hue} 88% 64%), #ff2d6f)`,
        }}
      >
        {label ? initials(label) : <Logo size={48} />}
      </div>
    </div>
  );
}

export function Waveform({
  peaks, progress, bars = 56, onSeek, label = 'Seek',
}: { peaks: number[]; progress: number; bars?: number; onSeek?: (fraction: number) => void; label?: string }) {
  const data = resamplePeaks(peaks, bars);
  const playedUntil = Math.floor(progress * bars);
  const seekFrom = (clientX: number, el: HTMLDivElement) => {
    const r = el.getBoundingClientRect();
    onSeek?.(Math.max(0, Math.min(1, (clientX - r.left) / r.width)));
  };
  return (
    <div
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

/** Instantaneous loudness from the stored peaks at the current position (no Web Audio needed). */
export function ampAt(peaks: number[], progress: number, playing: boolean): number {
  if (!playing || peaks.length === 0) return 0;
  const i = Math.min(peaks.length - 1, Math.max(0, Math.floor(progress * peaks.length)));
  const wobble = 0.85 + 0.15 * Math.sin(progress * 400);
  return Math.max(0, Math.min(1, (peaks[i] ?? 0) * wobble));
}

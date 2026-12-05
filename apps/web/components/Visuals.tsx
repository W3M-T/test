import { accentGradient, brandHue, getTopic } from '@poddn/core';
import type { CSSProperties } from 'react';
import { initials } from '@/lib/audio';
import { Logo } from './Icons';

export function topicHue(topic: string | null | undefined): number {
  return getTopic(topic)?.hue ?? brandHue;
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

export function Avatar({ name, seed, size = 40, anonymous, src }: { name: string; seed: string; size?: number; anonymous?: boolean; src?: string | null }) {
  const photo = !anonymous && src ? src : null;
  return (
    <span
      className="avatar"
      style={{
        width: size,
        height: size,
        fontSize: size * 0.36,
        background: anonymous ? 'linear-gradient(135deg, #3a3a40, #1a1a1e)' : avatarGradient(seed),
      }}
      aria-hidden
    >
      {anonymous ? '?' : initials(name)}
      {/* Over the initials, so a photo that fails to load still leaves the initials. */}
      {photo && <img src={photo} alt="" width={size} height={size} loading="lazy" decoding="async" />}
    </span>
  );
}

/** The voice orb: concentric rings that breathe with the speaker's loudness. */
export function VoiceOrb({ amp, hue, label, size = 240, anonymous, photo }: { amp: number; hue: number; label: string; size?: number; anonymous?: boolean; photo?: string | null }) {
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
            ? 'linear-gradient(135deg, #3a3a40, #1a1a1e)'
            : label
              ? `linear-gradient(135deg, hsl(${hue} 88% 64%), ${accentGradient[1]})`
              : 'radial-gradient(circle at 30% 25%, #1b1b1f, #050505)',
        }}
      >
        {label ? initials(label) : <Logo size={48} />}
        {photo && !anonymous && <img src={photo} alt="" loading="lazy" decoding="async" />}
      </div>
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

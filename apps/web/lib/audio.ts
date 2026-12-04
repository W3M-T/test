/**
 * Blurb audio URLs are absolute (Supabase Storage CDN) in production and relative demo
 * keys ("demo/02.m4a") in demo mode. Resolve against a base: "" for same-origin browser
 * playback, the absolute https site URL for Alexa and other devices.
 */
export function resolveAudioUrl(url: string | null | undefined, base = ''): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url)) return url;
  return `${base.replace(/\/+$/, '')}/${url.replace(/^\/+/, '')}`;
}

export function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
}

/** Gap between waveform bars in px — keep in sync with `.wave { gap }` in globals.css. */
export const WAVE_GAP = 3;
/** Thinnest bar we draw, in px. */
export const WAVE_MIN_BAR = 3;

/**
 * How many waveform bars fit in `width` px without overflowing or getting thinner than
 * WAVE_MIN_BAR. Unknown width (SSR, not laid out yet) → `max`; never fewer than `min`.
 */
export function waveBarsFor(width: number, max: number, min = 12): number {
  if (!(width > 0)) return max;
  return Math.max(min, Math.min(max, Math.floor((width + WAVE_GAP) / (WAVE_MIN_BAR + WAVE_GAP))));
}

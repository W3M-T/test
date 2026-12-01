/** Default number of bars stored per blurb. Clients resample for their width. */
export const WAVEFORM_BARS = 64;

/** Resample peaks to `n` bars using max-pooling (keeps transients visible). */
export function resamplePeaks(peaks: readonly number[], n: number): number[] {
  if (n <= 0) return [];
  if (peaks.length === 0) return new Array(n).fill(0.08);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const start = Math.floor((i * peaks.length) / n);
    const end = Math.max(start + 1, Math.floor(((i + 1) * peaks.length) / n));
    let max = 0;
    for (let j = start; j < end && j < peaks.length; j++) max = Math.max(max, peaks[j]!);
    out.push(max);
  }
  return out;
}

/** Normalize so the loudest bar is 1 and quiet bars stay visible (min height). */
export function normalizePeaks(peaks: readonly number[], floor = 0.06): number[] {
  const max = Math.max(0, ...peaks);
  if (max <= 0) return peaks.map(() => floor);
  return peaks.map((p) => Math.max(floor, Math.min(1, p / max)));
}

/** Convert recorder metering (dBFS, roughly -160..0) to a 0..1 bar height. */
export function meteringToLevel(db: number | undefined | null): number {
  if (db == null || !Number.isFinite(db)) return 0.05;
  const clamped = Math.max(-60, Math.min(0, db));
  return Math.max(0.05, Math.pow((clamped + 60) / 60, 2.2));
}

/** Deterministic pseudo-waveform for placeholders (seeded by id). */
export function placeholderPeaks(seed: string, n = WAVEFORM_BARS): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    const r = ((h ^ (h >>> 16)) >>> 0) / 4294967295;
    const envelope = 0.55 + 0.45 * Math.sin((i / n) * Math.PI);
    out.push(Math.max(0.08, Math.min(1, r * envelope + 0.1)));
  }
  return out;
}

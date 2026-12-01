import { normalizePeaks, WAVEFORM_BARS } from '@poddn/core';

/**
 * RMS per bucket over mono float PCM, normalized so the loudest bar is 1, rounded to
 * 2 decimals (keeps the stored array small: 64 bars ≈ 300 bytes of JSON).
 */
export function computePeaks(samples: Float32Array, bars = WAVEFORM_BARS): number[] {
  if (samples.length === 0 || bars <= 0) return new Array(Math.max(0, bars)).fill(0.06);
  const raw: number[] = [];
  for (let i = 0; i < bars; i++) {
    const start = Math.floor((i * samples.length) / bars);
    const end = Math.max(start + 1, Math.floor(((i + 1) * samples.length) / bars));
    let sum = 0;
    let n = 0;
    for (let j = start; j < end && j < samples.length; j++) {
      const v = samples[j]!;
      sum += v * v;
      n++;
    }
    raw.push(n ? Math.sqrt(sum / n) : 0);
  }
  return normalizePeaks(raw).map((p) => Math.round(p * 100) / 100);
}

/** Interpret a little-endian f32 PCM buffer (ffmpeg -f f32le) as samples. */
export function f32leToSamples(buf: Buffer): Float32Array {
  const count = Math.floor(buf.length / 4);
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) out[i] = buf.readFloatLE(i * 4);
  return out;
}

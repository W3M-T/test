import { describe, expect, it } from 'vitest';
import { WAVE_GAP, WAVE_MIN_BAR, waveBarsFor } from '@/lib/audio';

describe('waveBarsFor (waveform never overflows its card)', () => {
  const fits = (width: number, bars: number) => bars * WAVE_MIN_BAR + (bars - 1) * WAVE_GAP <= width;

  it('fits narrow phone widths', () => {
    for (const w of [150, 180, 212, 240, 277]) {
      const n = waveBarsFor(w, 56);
      expect(n).toBeLessThan(56);
      expect(fits(w, n)).toBe(true);
      expect(fits(w, n + 1)).toBe(false); // uses all the room it has
    }
  });
  it('caps at the requested bar count on wide layouts', () => {
    expect(waveBarsFor(380, 56)).toBe(56);
    expect(waveBarsFor(2000, 56)).toBe(56);
  });
  it('falls back sensibly before layout and on tiny widths', () => {
    expect(waveBarsFor(0, 56)).toBe(56);
    expect(waveBarsFor(Number.NaN, 56)).toBe(56);
    expect(waveBarsFor(20, 56)).toBe(12);
  });
});

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MARKETING_PAGES } from '@/lib/marketing';
import { OG_LAYOUT_VERSION, OG_SAFE_WIDTH, OG_SIZE, headlineSize, ogBackground, podTitleBalanced, podTitleSize, sampleBars } from '@/lib/og/layout';

/** Rough line count: the card font averages a little under half its size per character. */
const linesAt = (text: string, fontSize: number, width: number) => Math.ceil((text.length * fontSize * 0.47) / width);

describe('share card layout', () => {
  it('keeps the content column inside the square a phone crops to', () => {
    // Facebook's phone views and WhatsApp show the middle square of the 1200×630 card.
    expect(OG_SAFE_WIDTH).toBeLessThan(OG_SIZE.height);
    expect(OG_SAFE_WIDTH + 24 + 2 * 20).toBeLessThanOrEqual(OG_SIZE.height); // the pod card, with a margin
  });

  it('shrinks the headline as it gets longer, never grows it', () => {
    const sizes = [10, 19, 20, 24, 25, 36, 60].map((n) => headlineSize(['x'.repeat(n), 'y']));
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
    expect(headlineSize(['', ''])).toBe(64);
  });

  it('fits every marketing headline in the column in at most two lines a part', () => {
    for (const p of MARKETING_PAGES) {
      const size = headlineSize(p.h1);
      for (const part of p.h1) expect(linesAt(part, size, OG_SAFE_WIDTH), `${p.path}: ${part}`).toBeLessThanOrEqual(2);
    }
  });

  it('fits the longest allowed pod title (140 characters, plus quotes) in four lines', () => {
    const inner = OG_SAFE_WIDTH + 24 - 2 * 36;
    for (const n of [1, 12, 40, 41, 78, 79, 116, 117, 142]) {
      const title = 'x'.repeat(n);
      expect(linesAt(title, podTitleSize(title), inner), `${n} characters`).toBeLessThanOrEqual(4);
    }
    const sizes = [1, 40, 41, 78, 79, 116, 117, 142].map((n) => podTitleSize('x'.repeat(n)));
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a));
  });

  it('only balances titles short enough not to need the full width', () => {
    expect(podTitleBalanced('x'.repeat(78))).toBe(true);
    expect(podTitleBalanced('x'.repeat(79))).toBe(false);
  });

  it('samples the whole waveform, keeping its peaks', () => {
    const wave = Array.from({ length: 120 }, (_, i) => (i === 119 ? 1 : i === 60 ? 0.9 : 0.1));
    const bars = sampleBars(wave, 28);
    expect(bars).toHaveLength(28);
    expect(bars[27]).toBe(1); // the end of the pod is on the card, not just its first seconds
    expect(Math.max(...bars.slice(13, 15))).toBe(0.9);
    expect(sampleBars([0.2, 0.4], 28)).toEqual([0.2, 0.4]);
    expect(sampleBars(wave, 0)).toEqual([]);
  });

  it('centres the main glow and mirrors the side ones', () => {
    const bg = ogBackground(200, 220);
    expect(bg).toContain('circle at 50% 0%');
    expect(bg).toContain('circle at 0% 100%');
    expect(bg).toContain('circle at 100% 100%');
  });

  it('marks every share-image route with the current layout version, so its URL changes when the look does', () => {
    const appDir = join(__dirname, '..', 'app');
    const routes = (readdirSync(appDir, { recursive: true }) as string[]).filter((f) => /(^|[\\/])opengraph-image\.tsx$/.test(f));
    expect(routes.length).toBeGreaterThanOrEqual(10);
    for (const f of routes) {
      const first = readFileSync(join(appDir, f), 'utf8').split('\n')[0];
      expect(first, f).toMatch(new RegExp(`^// og-layout: ${OG_LAYOUT_VERSION}\\b`));
    }
  });
});

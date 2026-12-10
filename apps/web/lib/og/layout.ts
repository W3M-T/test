/**
 * Share-card layout rules.
 *
 * Cards are 1200×630, but not every app shows all of it: Facebook's phone views, WhatsApp and some
 * chat apps crop to a square around the centre. So everything that matters (logo, words, waveform)
 * sits in a centred column narrower than that square, and nothing is pinned to the left or right
 * edge. Whatever the crop, the card reads as centred and nothing is cut off.
 */
export const OG_SIZE = { width: 1200, height: 630 } as const;

/**
 * Bump this when the look of a card changes, then update the `og-layout` line at the top of every
 * `opengraph-image.tsx` to match (test/og.test.ts checks they agree).
 *
 * Why: Next puts a hash of each `opengraph-image.tsx` file on its image URL, and Facebook, WhatsApp
 * and the rest cache a share image by its URL. A change made only in `lib/og` leaves those hashes,
 * and so the URLs, as they were, and the apps keep showing the old picture. Editing the line in
 * each file changes its hash, which is what makes them fetch the new one.
 */
export const OG_LAYOUT_VERSION = 2;

/** Width of the centred column. The square crop is 630 wide; this leaves a margin inside it. */
export const OG_SAFE_WIDTH = 560;

/** Headline size on the brand card. The longer of the two lines decides; the longest ones wrap. */
export function headlineSize(lines: readonly string[]): number {
  const longest = Math.max(0, ...lines.map((l) => l.length));
  return longest <= 19 ? 64 : longest <= 24 ? 54 : 46;
}

/** Title size on a pod's card: a title can run to 140 characters and has to fit in four lines. */
export function podTitleSize(title: string): number {
  const n = title.length;
  return n <= 40 ? 52 : n <= 78 ? 42 : n <= 116 ? 34 : 29;
}

/** Short titles get evenly balanced lines; long ones need every line's full width. */
export function podTitleBalanced(title: string): boolean {
  return title.length <= 78;
}

/**
 * Card background: one glow top-centre behind the content, and a fainter one in each bottom corner
 * so the full-width card isn't empty at the sides. `hue` and `hue2` are HSL hues.
 */
export function ogBackground(hue: number, hue2: number): string {
  return [
    `radial-gradient(circle at 50% 0%, hsl(${hue} 92% 55% / 0.3), transparent 55%)`,
    `radial-gradient(circle at 0% 100%, hsl(${hue2} 88% 50% / 0.2), transparent 45%)`,
    `radial-gradient(circle at 100% 100%, hsl(${hue2} 88% 50% / 0.2), transparent 45%)`,
    '#050505',
  ].join(', ');
}

/** `count` bars across the whole waveform (the loudest moment of each stretch), not just its start. */
export function sampleBars(waveform: readonly number[], count: number): number[] {
  if (count <= 0) return [];
  if (waveform.length <= count) return [...waveform];
  return Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * waveform.length) / count);
    const to = Math.max(from + 1, Math.floor(((i + 1) * waveform.length) / count));
    return Math.max(...waveform.slice(from, to));
  });
}

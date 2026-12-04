import { describe, expect, it } from 'vitest';
import { LOGO, logoSvg } from '../src/logo';

describe('logo', () => {
  it('bars stay inside the mark and are symmetric about the tallest one', () => {
    for (const b of LOGO.bars) {
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.x + b.w).toBeLessThanOrEqual(LOGO.width);
      expect(b.y + b.h).toBeLessThanOrEqual(LOGO.height);
    }
    const hs = LOGO.bars.map((b) => b.h);
    expect(hs).toEqual([...hs].reverse());
    expect(Math.max(...hs)).toBe(hs[3]);
  });

  it('renders a tight mark-only SVG by default', () => {
    const svg = logoSvg();
    expect(svg).toContain(`viewBox="0 0 ${LOGO.width} ${LOGO.height}"`);
    expect(svg).toContain(LOGO.letter);
    expect(svg.match(/<rect /g)).toHaveLength(LOGO.bars.length);
    expect(svg).not.toContain('<rect width=');
  });

  it('centres the mark on a square canvas at the requested scale', () => {
    const svg = logoSvg({ canvas: 1000, scale: 0.5, background: '#050505', radius: 12, id: 'x' });
    expect(svg).toContain('<rect width="1000" height="1000" rx="12" fill="#050505"/>');
    const m = /translate\(([\d.]+) ([\d.]+)\) scale\(([\d.]+)\)/.exec(svg);
    expect(m).not.toBeNull();
    const [tx, ty, k] = [Number(m![1]), Number(m![2]), Number(m![3])];
    expect(LOGO.height * k).toBeCloseTo(500, 0);
    expect(tx * 2 + LOGO.width * k).toBeCloseTo(1000, 0);
    expect(ty * 2 + LOGO.height * k).toBeCloseTo(1000, 0);
    expect(svg).toContain('fill="url(#x)"');
  });
});

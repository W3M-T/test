import { describe, expect, it } from 'vitest';
import { MARKETING_PAGES, marketingPage, pageAsText } from '@/lib/marketing';

describe('marketing pages', () => {
  it('has at least 10 pages with unique paths', () => {
    expect(MARKETING_PAGES.length).toBeGreaterThanOrEqual(10);
    expect(new Set(MARKETING_PAGES.map((p) => p.path)).size).toBe(MARKETING_PAGES.length);
  });
  it('only links to pages that exist', () => {
    for (const p of MARKETING_PAGES) for (const r of p.related) expect(marketingPage(r), `${p.path} → ${r}`).toBeDefined();
  });
  it('keeps titles and descriptions inside search-result limits', () => {
    for (const p of MARKETING_PAGES) {
      const shown = p.title.includes('Poddn') ? p.title : `${p.title} · Poddn`;
      expect(shown.length, p.path).toBeLessThanOrEqual(65);
      expect(p.description.length, p.path).toBeLessThanOrEqual(160);
      expect(p.faq.length, p.path).toBeGreaterThanOrEqual(3);
    }
  });
  it('never calls a post a blurb', () => {
    for (const p of MARKETING_PAGES) expect(pageAsText(p) + p.title + p.description).not.toMatch(/blurb/i);
  });
});

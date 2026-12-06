import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { getTag, TAGS } from '@poddn/core';
import { describe, expect, it } from 'vitest';
import { HUB_PATH, MARKETING_PAGES, marketingPage, pageAsText, pagesIn } from '@/lib/marketing';
import nextConfig, { RETIRED_PAGES } from '../next.config';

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
  it('uses photos that exist', () => {
    for (const p of MARKETING_PAGES) {
      if (p.photo) expect(existsSync(join(__dirname, '..', 'public', 'pages', `${p.photo.key}.jpg`)), p.path).toBe(true);
    }
  });
});

describe('every kind of parent', () => {
  const parentTags = TAGS.filter((t) => t.parent).map((t) => t.slug);

  it('links only to real parent tags', () => {
    for (const p of MARKETING_PAGES) for (const t of p.tags ?? []) expect(getTag(t)?.parent, `${p.path} → #${t}`).toBe(true);
  });
  it('has a page for every kind of parent tag except the kids’ ages', () => {
    const covered = new Set(pagesIn('for').flatMap((p) => p.tags ?? []));
    const ages = ['newborns', 'toddlers', 'teens'];
    expect(parentTags.filter((t) => !ages.includes(t) && !covered.has(t))).toEqual([]);
  });
  it('names grandparents, step-parents, foster and adoptive parents and guardians', () => {
    const navs = pagesIn('for').map((p) => p.nav).join(' | ');
    for (const who of ['Moms', 'Dads', 'Grandparents', 'Step-parents', 'Single parents', 'Foster & adoptive', 'Guardians']) expect(navs).toContain(who);
  });
});

describe('retired pages', () => {
  it('redirect permanently to a page that exists and never shadow a live one', async () => {
    const redirects = await nextConfig.redirects!();
    expect(redirects).toEqual(RETIRED_PAGES.map(([source, destination]) => ({ source, destination, permanent: true })));
    for (const [from, to] of RETIRED_PAGES) {
      expect(marketingPage(from), from).toBeUndefined();
      expect(to === HUB_PATH || !!marketingPage(to), `${from} → ${to}`).toBe(true);
    }
  });
});

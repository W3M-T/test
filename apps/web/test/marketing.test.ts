import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ANON_DAILY_LIMIT, ANON_MIN_ACCOUNT_DAYS, ANON_MIN_AGE, getTag, MAX_BLURB_MINUTES, MIN_AGE, MIN_BLURB_MS, TAGS, TOPICS } from '@poddn/core';
import { describe, expect, it } from 'vitest';
import { LEGAL } from '@/lib/legal';
import { HUB_PATH, inlineLinks, MARKETING_PAGES, marketingPage, marketingPageOrThrow, pageAsText, pagesIn, picksOf, plainText, richParts, slugsIn } from '@/lib/marketing';
import { marketingJsonLd } from '@/lib/seo';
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
  it('has pages for Black parents, moms and dads, linked from the homepage', () => {
    const home = readFileSync(join(__dirname, '..', 'app', 'page.tsx'), 'utf8');
    for (const path of ['/for/black-parents', '/for/black-moms', '/for/black-dads']) {
      const p = marketingPageOrThrow(path);
      expect(p.group, path).toBe('for');
      expect(home, path).toContain(`'${path}'`);
    }
  });
  it('names grandparents, step-parents, foster and adoptive parents and guardians', () => {
    const navs = pagesIn('for').map((p) => p.nav).join(' | ');
    for (const who of ['Moms', 'Dads', 'Grandparents', 'Step-parents', 'Single parents', 'Foster & adoptive', 'Guardians']) expect(navs).toContain(who);
  });
});

describe('copy that links and emphasises', () => {
  /** Site pages that aren't marketing pages but may be linked from the copy. */
  const STATIC = [HUB_PATH, '/listen', '/signup', '/guidelines', '/safety', '/support', '/privacy', '/terms'];

  it('splits rich text into runs, links and bold', () => {
    expect(richParts('See [the list](/best/x), **really**.')).toEqual([
      { text: 'See ' }, { text: 'the list', href: '/best/x' }, { text: ', ' }, { text: 'really', bold: true }, { text: '.' },
    ]);
    expect(plainText('See [the list](/best/x), **really**.')).toBe('See the list, really.');
  });
  it('only links to pages that exist, and never to itself', () => {
    for (const p of MARKETING_PAGES) {
      for (const href of inlineLinks(p)) {
        expect(STATIC.includes(href) || !!marketingPage(href), `${p.path} → ${href}`).toBe(true);
        expect(href, p.path).not.toBe(p.path);
      }
    }
  });
  it('links every new kind of page from somewhere in the copy', () => {
    const linked = new Set(MARKETING_PAGES.flatMap((p) => [...inlineLinks(p), ...p.related]));
    for (const p of [...pagesIn('best'), ...pagesIn('voice'), marketingPageOrThrow('/what-is-poddn'), marketingPageOrThrow('/vs/peanut'), marketingPageOrThrow('/vs/reddit')]) {
      expect(linked.has(p.path), p.path).toBe(true);
    }
  });
});

describe('roundups', () => {
  const roundups = pagesIn('best');

  it('exist, with a route for each', () => {
    expect(roundups.length).toBeGreaterThanOrEqual(2);
    expect(slugsIn('best').map((s) => s.slug)).toEqual(roundups.map((p) => p.path.replace('/best/', '')));
  });
  it('say who wrote them, that Poddn is on the list, and when the facts were checked', () => {
    for (const p of roundups) {
      expect(p.byline, p.path).toBeTruthy();
      expect(p.disclosure, p.path).toMatch(/We make Poddn/);
      expect(p.checked, p.path).toMatch(/^[A-Z][a-z]+ \d{1,2}, \d{4}$/);
      expect(p.them, p.path).toBeTruthy();
    }
  });
  it('list Poddn once, and give every other entry a link, strengths and weaknesses', () => {
    for (const p of roundups) {
      const picks = picksOf(p);
      expect(picks.length, p.path).toBeGreaterThanOrEqual(5);
      expect(picks.filter((x) => x.us).map((x) => x.name), p.path).toEqual(['Poddn']);
      expect(new Set(picks.map((x) => x.name)).size, p.path).toBe(picks.length);
      for (const x of picks) {
        if (!x.us) expect(x.url, `${p.path} ${x.name}`).toMatch(/^https:\/\//);
        expect(x.good.length, `${p.path} ${x.name} good`).toBeGreaterThanOrEqual(2);
        // Ours included: a list that can't name a weakness of its own entry isn't honest.
        expect(x.weak.length, `${p.path} ${x.name} weak`).toBeGreaterThanOrEqual(2);
        expect(x.body.length, `${p.path} ${x.name}`).toBeGreaterThanOrEqual(1);
        expect(x.facts.length, `${p.path} ${x.name}`).toBeGreaterThanOrEqual(2);
      }
    }
  });
  it('keep tables rectangular, with Poddn in the highlighted column', () => {
    for (const p of MARKETING_PAGES) {
      for (const b of p.blocks) {
        if (b.type !== 'matrix') continue;
        expect(b.cols[1], p.path).toBe('Poddn');
        for (const r of b.rows) expect(r.length, `${p.path} ${r[0]}`).toBe(b.cols.length);
      }
    }
  });
  it('describe themselves to search engines as a list of the apps shown', () => {
    for (const p of roundups) {
      const graph = marketingJsonLd(p, 'Why Poddn')['@graph'] as Record<string, unknown>[];
      const list = graph.find((n) => n['@type'] === 'ItemList') as { numberOfItems: number; itemListElement: { position: number; item: { name: string; url: string } }[] };
      expect(list.numberOfItems, p.path).toBe(picksOf(p).length);
      expect(list.itemListElement.map((e) => e.item.name), p.path).toEqual(picksOf(p).map((x) => x.name));
      for (const e of list.itemListElement) expect(e.item.url, `${p.path} ${e.item.name}`).toMatch(/^https?:\/\//);
      expect(graph.some((n) => n['@type'] === 'FAQPage'), p.path).toBe(true);
    }
  });
});

describe('facts about other products', () => {
  it('come with sources and the date they were checked, together', () => {
    for (const p of MARKETING_PAGES) {
      expect(!!p.checked, p.path).toBe(!!p.sources?.length);
      for (const [label, url] of p.sources ?? []) {
        expect(label, p.path).toBeTruthy();
        expect(url, `${p.path} ${label}`).toMatch(/^https:\/\//);
      }
      if (picksOf(p).some((x) => !x.us)) expect(p.sources?.length, p.path).toBeGreaterThan(0);
    }
  });
  it('are shown in the plain-text version too', () => {
    for (const p of MARKETING_PAGES) for (const [, url] of p.sources ?? []) expect(pageAsText(p), p.path).toContain(url);
  });
});

describe('facts about Poddn', () => {
  const all = MARKETING_PAGES.map((p) => `${p.description} ${pageAsText(p)}`).join('\n');

  it('match the product wherever the copy states them', () => {
    const what = pageAsText(marketingPageOrThrow('/what-is-poddn'));
    expect(what).toContain(`from ${MIN_BLURB_MS / 1000} seconds to ${MAX_BLURB_MINUTES} minutes`);
    expect(what).toContain(`ages ${MIN_AGE} and up`);
    expect(what).toContain(`Adults ${ANON_MIN_AGE} and over can post up to ${ANON_DAILY_LIMIT} anonymous pods a day once their account is ${ANON_MIN_ACCOUNT_DAYS} days old`);
    expect(what).toContain(LEGAL.entity);
    expect(what).toContain(TOPICS.map((t) => t.name).slice(0, -1).join(', '));
    for (const m of all.matchAll(/up to (\d+) (?:fully )?anonymous pods a day/g)) expect(Number(m[1]), m[0]).toBe(ANON_DAILY_LIMIT);
    for (const m of all.matchAll(/pods? (?:run |runs )?(?:from )?(\d+) seconds to (\d+) minutes/gi)) expect([Number(m[1]), Number(m[2])], m[0]).toEqual([MIN_BLURB_MS / 1000, MAX_BLURB_MINUTES]);
  });
  it('never claim tests, reviews or user numbers we don’t have', () => {
    expect(all).not.toMatch(/we(?:’ve| have)? tested (?:all|each|every|them|these)|hands-on|our users say|\d[\d,.]* (?:million )?(?:parents|users|members) (?:use|on|trust) Poddn|rated \d|stars?\b/i);
  });
});

describe('essays on the human voice', () => {
  const essays = pagesIn('voice');
  const text = (p: (typeof essays)[number]) => `${p.title} ${p.description} ${pageAsText(p)}`;

  it('exist, with a route for each', () => {
    expect(essays.length).toBeGreaterThanOrEqual(3);
    expect(slugsIn('voice').map((s) => s.slug)).toEqual(essays.map((p) => p.path.replace('/voice/', '')));
    for (const file of ['page.tsx', 'opengraph-image.tsx']) expect(existsSync(join(__dirname, '..', 'app', 'voice', '[slug]', file)), file).toBe(true);
  });
  it('say who wrote them, that we have a stake, and which studies they rest on', () => {
    for (const p of essays) {
      expect(p.byline, p.path).toBeTruthy();
      expect(p.disclosure, p.path).toMatch(/We make Poddn/);
      expect(p.cites, p.path).toBe('research');
      expect(p.checked, p.path).toMatch(/^[A-Z][a-z]+ \d{1,2}, \d{4}$/);
      expect(p.sources?.length, p.path).toBeGreaterThanOrEqual(2);
      expect(p.published, p.path).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(pageAsText(p), p.path).toContain(`Studies and surveys checked ${p.checked}.`);
    }
  });
  it('are about the voice, and make no promise about who or what is on Poddn', () => {
    // We can't promise there will never be a bot or a synthetic voice, so the copy never says so.
    const promises = /\bbots?\b|\bAI\b|artificial intelligence|chatbot|dead internet|synthetic|deepfake|100% (?:human|real)|(?:humans?|people|parents)[- ]only|only (?:real|actual) (?:humans|people|parents)|(?:verified|guaranteed|certified|proven)(?: to be)? (?:human|real)|every (?:voice|pod|parent|person) (?:here |on Poddn )?is (?:real|human|a real)|never (?:a |any )?(?:fake|robot|machine)/i;
    for (const p of MARKETING_PAGES) expect(`${p.title} ${p.description} ${pageAsText(p)}`.match(promises)?.[0], p.path).toBeUndefined();
  });
  it('never present a study as being about Poddn', () => {
    for (const p of essays) expect(text(p)).not.toMatch(/(?:study|studies|trial|survey|research|experiments?) (?:of|on|about|with) Poddn|Poddn (?:users|parents|members) (?:are|feel|report|say)/i);
    expect(text(marketingPageOrThrow('/voice/why-a-human-voice-matters'))).toContain('None of these studies is about Poddn');
    expect(text(marketingPageOrThrow('/voice/hearing-real-parents'))).toContain('Poddn is not that program');
  });
  it('describe recording the way the recorder works', () => {
    const p = text(marketingPageOrThrow('/voice/recorded-in-real-time'));
    expect(p).toContain(`from ${MIN_BLURB_MS / 1000} seconds to ${MAX_BLURB_MINUTES} minutes`);
    expect(p).toContain(`up to ${MAX_BLURB_MINUTES} minutes`);
    // "No upload button" and "nothing to edit it with": true only while neither recorder takes a file.
    const web = ['components/record/Recorder.tsx', 'components/conversation/ReplyDock.tsx', 'lib/use-recorder.ts'].map((f) => readFileSync(join(__dirname, '..', f), 'utf8')).join('\n');
    expect(web).not.toMatch(/type="file"|showOpenFilePicker|\.files\b/);
    const phone = readFileSync(join(__dirname, '..', '..', 'mobile', 'app', 'record.tsx'), 'utf8');
    expect(phone).not.toMatch(/document-picker|DocumentPicker|image-picker|getDocumentAsync/);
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

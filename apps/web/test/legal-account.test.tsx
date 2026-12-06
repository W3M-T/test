import { ANON_MIN_AGE, MIN_AGE, SAFETY_EMAIL, SUPPORT_EMAIL } from '@poddn/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GettingHelp, KidsPrivacy } from '@/components/legal/Care';
import { GuidelinesContent, PrivacyContent, SafetyContent, SupportContent, TermsContent } from '@/components/legal/content';
import { claimFirstCareNotice } from '@/lib/care';
import { CRISIS_LINES, LEGAL_UPDATED } from '@/lib/legal';
import { exportFilename, handlesMatch, requestAccountDeletion } from '@/lib/account';
import { parseDsn, sentryEnvelope } from '@/lib/observability';
import { isPublicBlurb, parentLabel, visibleComments } from '@/lib/visibility';

describe('legal + trust pages', () => {
  const docs = { privacy: PrivacyContent, terms: TermsContent, guidelines: GuidelinesContent, safety: SafetyContent, support: SupportContent };
  for (const [name, Doc] of Object.entries(docs)) {
    it(`${name} is final: dated, no draft banner, no placeholders`, () => {
      const html = renderToStaticMarkup(<Doc />);
      expect(html).toContain(`Last updated: ${LEGAL_UPDATED}`);
      expect(html).not.toMatch(/data-draft-banner|pending legal review|\(draft\)/i);
      expect(html).not.toMatch(/\[[^\]]*(entity|address|governing|venue|counsel)[^\]]*\]/i);
      expect(html).not.toMatch(/placeholder — replace/i);
    });
  }
  it('states facts from @poddn/core', () => {
    const terms = renderToStaticMarkup(<TermsContent />);
    expect(terms).toContain(`at least ${MIN_AGE}`);
    expect(terms).toContain(`(${ANON_MIN_AGE}+)`);
    expect(terms).toMatch(/voice cloning/i);
    expect(renderToStaticMarkup(<PrivacyContent />)).toContain(SUPPORT_EMAIL);
    const safety = renderToStaticMarkup(<SafetyContent />);
    expect(safety).toContain(SAFETY_EMAIL);
    expect(safety).toMatch(/NCMEC|National Center for Missing/);
    expect(safety).toContain('id="copyright"');
  });
  it('names Pensy Group LLC, its address and Oklahoma law', () => {
    const terms = renderToStaticMarkup(<TermsContent />);
    const privacy = renderToStaticMarkup(<PrivacyContent />);
    for (const html of [terms, privacy]) {
      expect(html).toContain('Pensy Group LLC');
      expect(html).toContain('624 Denver Avenue, Suite 300B, Tulsa, OK 74119, USA');
    }
    expect(terms).toContain('laws of the State of Oklahoma');
    expect(terms).toContain('Tulsa County, Oklahoma');
  });
  it('lists every service provider that handles data, including the email sender', () => {
    const privacy = renderToStaticMarkup(<PrivacyContent />);
    for (const name of ['Supabase', 'Vercel', 'Railway', 'Resend', 'OpenAI']) expect(privacy).toContain(`<td>${name}</td>`);
    expect(privacy).toMatch(/staff can see account details/i);
    expect(privacy).toMatch(/date of birth is never shown/i);
  });
});

describe('kids’ privacy and getting help', () => {
  const crisis = /988|741741|1-833-852-6262|1-800-944-4773|1-800-422-4453|1-800-799-7233|findahelpline/;
  it('is in the Terms and the Privacy Policy, word for word the same', () => {
    const kids = renderToStaticMarkup(<KidsPrivacy />);
    const help = renderToStaticMarkup(<GettingHelp />);
    for (const html of [renderToStaticMarkup(<TermsContent />), renderToStaticMarkup(<PrivacyContent />)]) {
      expect(html).toContain(kids);
      expect(html).toContain(help);
    }
    expect(kids).toMatch(/delete it/);
    expect(kids).toMatch(/full name/);
    expect(kids).toMatch(/school, daycare or camp/);
    for (const line of CRISIS_LINES) expect(help).toContain(line.name.replace(/&/g, '&amp;'));
    expect(help).toContain('href="tel:988"');
    expect(help).toMatch(/call 911/);
  });
  it('is nowhere else: no crisis lines on the safety, guidelines or support pages', () => {
    for (const Doc of [SafetyContent, GuidelinesContent, SupportContent]) {
      expect(renderToStaticMarkup(<Doc />)).not.toMatch(crisis);
    }
  });
  it('is nowhere else in the code either: only lib/legal.ts and components/legal/Care.tsx hold crisis lines', async () => {
    const { readdirSync, readFileSync, statSync } = await import('node:fs');
    const { join, relative } = await import('node:path');
    const root = join(__dirname, '..');
    const allowed = new Set(['lib/legal.ts', 'components/legal/Care.tsx']);
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        if (['node_modules', '.next', 'test'].includes(name)) continue;
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (/\.(tsx?|mdx?)$/.test(name) && /tel:988|741741|1-833-852-6262|findahelpline|Crisis Lifeline/.test(readFileSync(path, 'utf8'))) hits.push(relative(root, path));
      }
    };
    for (const dir of ['app', 'components', 'lib']) walk(join(root, dir));
    walk(join(root, '..', 'mobile', 'app'));
    walk(join(root, '..', 'mobile', 'src'));
    expect(hits.filter((h) => !allowed.has(h))).toEqual([]);
    expect(hits.sort()).toEqual([...allowed].sort());
  });
  it('opens by itself once per account, then never again', async () => {
    const calls: [string, unknown][] = [];
    const client = (seen: boolean, fail = false) => ({
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        calls.push([fn, args]);
        if (fail) return { data: null, error: new Error('down') };
        return { data: fn === 'get_my_settings' ? { care_notice_seen: seen } : {}, error: null };
      },
    });
    expect(await claimFirstCareNotice(client(false))).toBe(true);
    expect(calls).toContainEqual(['update_my_settings', { p_patch: { care_notice_seen: true } }]);
    calls.length = 0;
    expect(await claimFirstCareNotice(client(true))).toBe(false);
    expect(calls.map(([fn]) => fn)).toEqual(['get_my_settings']);
    expect(await claimFirstCareNotice(client(false, true))).toBe(false);
  });
});

describe('account deletion', () => {
  it('only calls delete_my_account after the username matches', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: null }));
    expect(await requestAccountDeletion({ rpc }, 'maya', 'maya.talks')).toMatchObject({ ok: false });
    expect(await requestAccountDeletion({ rpc }, '', 'maya.talks')).toMatchObject({ ok: false });
    expect(await requestAccountDeletion({ rpc }, 'maya.talks', null)).toMatchObject({ ok: false });
    expect(rpc).not.toHaveBeenCalled();
    expect(await requestAccountDeletion({ rpc }, ' @Maya.Talks ', 'maya.talks')).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('delete_my_account');
  });
  it('surfaces database errors', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { message: 'not authenticated' } }));
    expect(await requestAccountDeletion({ rpc }, 'maya.talks', 'maya.talks')).toEqual({ ok: false, error: 'not authenticated' });
  });
  it('helpers', () => {
    expect(handlesMatch('MAYA.talks', 'maya.talks')).toBe(true);
    expect(handlesMatch('maya', undefined)).toBe(false);
    expect(exportFilename('Maya.Talks', new Date('2026-12-02T10:00:00Z'))).toBe('poddn-maya.talks-2026-12-02.json');
  });
});

describe('visibility + observability helpers', () => {
  it('hides held/removed blurbs and hidden comments', () => {
    expect(isPublicBlurb({ status: 'ready' })).toBe(true);
    expect(isPublicBlurb({ status: 'held' })).toBe(false);
    expect(isPublicBlurb({ status: 'removed' })).toBe(false);
    expect(visibleComments([{ hidden: true }, { hidden: false }, {}])).toHaveLength(2);
  });
  it('labels removed parents without leaking them', () => {
    expect(parentLabel({ id: 'x', title: null, author_handle: null, unavailable: true }, false)).toEqual({ prefix: 'Replying to a removed pod', handle: null });
    expect(parentLabel({ id: 'x', title: 't', author_handle: 'maya.talks' }, true)).toEqual({ prefix: 'Duet with', handle: 'maya.talks' });
  });
  it('parses Sentry DSNs and builds envelopes', () => {
    expect(parseDsn('https://abc123@o1.ingest.sentry.io/42')).toEqual({ envelopeUrl: 'https://o1.ingest.sentry.io/api/42/envelope/', publicKey: 'abc123' });
    expect(parseDsn('')).toBeNull();
    expect(parseDsn('not a url')).toBeNull();
    const lines = sentryEnvelope(new Error('boom'), { surface: 'server', path: '/b/1' }).split('\n');
    expect(lines).toHaveLength(3);
    expect(JSON.parse(lines[2]!).exception.values[0].value).toBe('boom');
  });
});

import { ANON_MIN_AGE, MIN_AGE, SAFETY_EMAIL, SUPPORT_EMAIL } from '@poddn/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { GuidelinesContent, PrivacyContent, SafetyContent, SupportContent, TermsContent } from '@/components/legal/content';
import { exportFilename, handlesMatch, requestAccountDeletion } from '@/lib/account';
import { parseDsn, sentryEnvelope } from '@/lib/observability';
import { isPublicBlurb, parentLabel, visibleComments } from '@/lib/visibility';

describe('legal + trust pages', () => {
  const docs = { privacy: PrivacyContent, terms: TermsContent, guidelines: GuidelinesContent, safety: SafetyContent, support: SupportContent };
  for (const [name, Doc] of Object.entries(docs)) {
    it(`${name} renders with the draft banner`, () => {
      const html = renderToStaticMarkup(<Doc />);
      expect(html).toContain('data-draft-banner');
      expect(html).toMatch(/pending legal review/i);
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
    expect(safety).toMatch(/988/);
    expect(safety).toContain('id="copyright"');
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
    expect(parentLabel({ id: 'x', title: null, author_handle: null, unavailable: true }, false)).toEqual({ prefix: 'Replying to a removed blurb', handle: null });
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

// WWTB on the Poddn web app: host routing and headers (acceptance 1, 10), the RPC client, link
// safety in the UI (8), time display, and the screens rendered from fixtures. The rules themselves
// (cutoff, DST, caps, five picks, access) are tested in supabase/tests/zz_wwtb_test.sql and
// wwtb_concurrency.sh; summaries in services/worker/test/wwtb.test.ts.
import type { SupabaseClient } from '@supabase/supabase-js';
import { NextRequest } from 'next/server';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as robotsGet } from '@/app/wwtb/robots.txt/route';
import { wwtbMetadata as wwtbMeta } from '@/lib/wwtb/meta';
import { AdminView } from '@/components/wwtb/Admin';
import { BoardView } from '@/components/wwtb/Board';
import { CodeForm, formatCode, JoinForm, SignInCard } from '@/components/wwtb/Gate';
import { codeLink } from '@/components/wwtb/Admin';
import { PastListView, PastWeekView, RundownView } from '@/components/wwtb/Rundown';
import { TopicForm } from '@/components/wwtb/TopicForm';
import { config, proxy } from '@/proxy';
import { createWwtbApi } from '@/lib/wwtb/api';
import { EMBED_ORIGINS } from '@/lib/wwtb/embeds';
import { isWwtbHost, wwtbBase, wwtbCsp, wwtbPathsAllowedOn, wwtbRewritePath } from '@/lib/wwtb/host';
import { fmtCutoff, fmtDayTime, fmtTimeLeft, fmtWeekdayTime, parseLocalDateTime } from '@/lib/wwtb/time';
import { byVotes, linkError, MAX_TOPICS_PER_PERSON, picksOf, rundownText, safeHref, siteName, summaryView, topFive } from '@/lib/wwtb/util';
import { boardFixture, eventsFixture, pastWeekFixture, pastWeeksFixture, rosterFixture, TZ } from './wwtb-fixtures';

const noopAsync = async () => {};
const noopActions = { select: noopAsync, deselect: noopAsync, withdraw: noopAsync, retry: noopAsync, remove: noopAsync, vote: noopAsync };

const req = (url: string, init: { host?: string; cookie?: string } = {}) =>
  new NextRequest(url, { headers: { ...(init.host ? { host: init.host } : {}), ...(init.cookie ? { cookie: init.cookie } : {}) } });

afterEach(() => vi.unstubAllEnvs());

describe('WWTB host routing', () => {
  it('knows its hosts', () => {
    expect(isWwtbHost('wwtb.poddn.com')).toBe(true);
    expect(isWwtbHost('WWTB.poddn.com:443')).toBe(true);
    expect(isWwtbHost('wwtb.localhost:3000')).toBe(true);
    expect(isWwtbHost('poddn.com')).toBe(false);
    expect(isWwtbHost('www.poddn.com')).toBe(false);
    expect(isWwtbHost('wwtb.poddn.com.evil.example')).toBe(false);
    expect(wwtbBase('wwtb.poddn.com')).toBe('');
    expect(wwtbBase('localhost:3000')).toBe('/wwtb');
  });

  it('maps every page path on the WWTB host to the /wwtb pages, passing sign-in helpers through', () => {
    expect(wwtbRewritePath('/')).toBe('/wwtb');
    expect(wwtbRewritePath('/rundown')).toBe('/wwtb/rundown');
    expect(wwtbRewritePath('/past/2026-12-07')).toBe('/wwtb/past/2026-12-07');
    expect(wwtbRewritePath('/admin')).toBe('/wwtb/admin');
    expect(wwtbRewritePath('/robots.txt')).toBe('/wwtb/robots.txt');
    expect(wwtbRewritePath('/record')).toBe('/wwtb/record'); // Poddn pages don't show on the WWTB host
    expect(wwtbRewritePath('/signup')).toBe('/wwtb/signup'); // no open sign-up there: join with a code
    for (const p of ['/_next/static/x.js', '/api/auth/login', '/api/auth/wwtb-join', '/auth/callback', '/forgot-password', '/reset-password']) expect(wwtbRewritePath(p)).toBeNull();
  });

  it('proxy: rewrites with noindex, origin-only referrers, no-store and a nonce CSP on wwtb.poddn.com', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://abc.supabase.co');
    const res = proxy(req('https://wwtb.poddn.com/rundown', { host: 'wwtb.poddn.com' }));
    expect(res.headers.get('x-middleware-rewrite')).toBe('https://wwtb.poddn.com/wwtb/rundown');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('cache-control')).toMatch(/no-store/);
    expect(res.headers.get('strict-transport-security')).toMatch(/max-age=/);
    const csp = res.headers.get('content-security-policy')!;
    expect(csp).toMatch(/script-src 'self' 'nonce-[A-Za-z0-9+/=]+' 'strict-dynamic'/);
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co wss://abc.supabase.co");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('upgrade-insecure-requests');
    // A signed-in visit to "/" on the WWTB host stays on WWTB (no /record redirect).
    const home = proxy(req('https://wwtb.poddn.com/', { host: 'wwtb.poddn.com', cookie: 'sb-abc-auth-token=base64-x' }));
    expect(home.headers.get('location')).toBeNull();
    expect(home.headers.get('x-middleware-rewrite')).toBe('https://wwtb.poddn.com/wwtb');
  });

  it('proxy: sign-in helpers pass through on the WWTB host, still noindex', () => {
    const res = proxy(req('https://wwtb.poddn.com/forgot-password', { host: 'wwtb.poddn.com' }));
    expect(res.headers.get('x-middleware-rewrite')).toBeNull();
    expect(res.headers.get('x-middleware-next')).toBe('1');
    expect(res.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
  });

  it('proxy: /wwtb does not exist on the production poddn.com host (allowed in dev and previews)', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(proxy(req('https://www.poddn.com/wwtb', { host: 'www.poddn.com' })).status).toBe(404);
    expect(proxy(req('https://www.poddn.com/wwtb/admin', { host: 'www.poddn.com' })).status).toBe(404);
    vi.stubEnv('VERCEL_ENV', 'preview');
    expect(wwtbPathsAllowedOn('poddn-git-x.vercel.app')).toBe(true);
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('VERCEL_ENV', '');
    expect(proxy(req('http://localhost:3000/wwtb', { host: 'localhost:3000' })).headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
  });

  it('matcher keeps the proxy off other Poddn pages', () => {
    expect(config.matcher).toContain('/');
    expect(config.matcher).toContain('/wwtb/:path*');
    const hostRule = config.matcher.find((m) => typeof m === 'object') as { has: { type: string; value: string }[] };
    expect(new RegExp(`^${hostRule.has[0]!.value}$`).test('wwtb.poddn.com')).toBe(true);
    expect(new RegExp(`^${hostRule.has[0]!.value}$`).test('poddn.com')).toBe(false);
  });

  it('robots.txt on the WWTB host disallows everything; pages are noindex with no social previews', async () => {
    const res = robotsGet();
    expect(await res.text()).toBe('User-Agent: *\nDisallow: /\n');
    expect(res.headers.get('x-robots-tag')).toMatch(/noindex/);
    expect(wwtbMeta.robots).toMatchObject({ index: false, follow: false });
    expect(wwtbMeta.openGraph).toBeNull();
    expect(wwtbMeta.twitter).toBeNull();
    expect(wwtbMeta.referrer).toBe('strict-origin-when-cross-origin');
  });

  it('CSP has no unsafe-inline scripts, only talks to Supabase (and Google sign-in) and frames only sign-in and chat players', () => {
    const csp = wwtbCsp('abc', 'https://x.supabase.co');
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toMatch(/connect-src 'self' https:\/\/x\.supabase\.co wss:\/\/x\.supabase\.co https:\/\/accounts\.google\.com\/gsi\/;/);
    expect(csp).toContain(`frame-src https://accounts.google.com/gsi/ ${EMBED_ORIGINS.join(' ')};`);
    expect(csp).not.toMatch(/googletagmanager|google-analytics|fonts\.googleapis/);
  });
});

describe('WWTB API client', () => {
  function fakeSb(result: { data?: unknown; error?: { message: string; code?: string } | null } = {}) {
    const rpc = vi.fn(async () => ({ data: result.data ?? null, error: result.error ?? null }));
    return { sb: { rpc } as unknown as SupabaseClient, rpc };
  }

  it('calls the wwtb_* RPCs with the right arguments and never sends a member id for attribution', async () => {
    const { sb, rpc } = fakeSb({ data: 1 });
    const api = createWwtbApi(sb);
    await api.addTopic(3, 'T', 'D', 'https://example.com');
    await api.editTopic(9, 'T', 'D', '');
    await api.select(3, 9);
    await api.deselect(3, 9);
    await api.move(3, 9, 'up');
    await api.removeTopic(9, 'dup');
    await api.updateMember(2, 'Jason', '', '@jason');
    await api.reopen(3, '2026-12-14T02:00:00.000Z');
    expect(rpc.mock.calls).toEqual([
      ['wwtb_add_topic', { p_week: 3, p_title: 'T', p_description: 'D', p_link: 'https://example.com' }],
      ['wwtb_edit_topic', { p_topic: 9, p_title: 'T', p_description: 'D', p_link: '' }],
      ['wwtb_select', { p_week: 3, p_topic: 9 }],
      ['wwtb_deselect', { p_week: 3, p_topic: 9 }],
      ['wwtb_move', { p_week: 3, p_topic: 9, p_direction: 'up' }],
      ['wwtb_admin_remove_topic', { p_topic: 9, p_reason: 'dup' }],
      ['wwtb_admin_update_member', { p_id: 2, p_name: 'Jason', p_note: '', p_account: '@jason' }],
      ['wwtb_admin_reopen', { p_week: 3, p_until: '2026-12-14T02:00:00.000Z' }],
    ]);
    for (const [, args] of rpc.mock.calls as unknown as [string, Record<string, unknown>][]) expect(Object.keys(args)).not.toContain('p_member');
  });

  it('surfaces the database message ("Five already selected…", "Submissions are closed…")', async () => {
    const api = createWwtbApi(fakeSb({ error: { message: 'Five already selected. Deselect one first.', code: 'P0001' } }).sb);
    await expect(api.select(1, 2)).rejects.toThrow('Five already selected. Deselect one first.');
    expect(await createWwtbApi(fakeSb({ data: null }).sb).me()).toEqual({ allowed: false });
  });
});

describe('WWTB helpers', () => {
  it('links: http(s) only in the form and when rendering', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'example.com', 'https://u:p@example.com/']) {
      expect(linkError(bad), bad).not.toBeNull();
      expect(safeHref(bad)).toBeNull();
    }
    expect(linkError('')).toBeNull();
    expect(linkError('https://www.example.com/a')).toBeNull();
    expect(siteName('https://www.example.com/a')).toBe('example.com');
  });

  it('summary states: pending, ready, unavailable (also when a run never finished)', () => {
    const now = new Date('2026-12-10T18:00:00Z');
    expect(summaryView({ summary_status: 'pending', summary_requested_at: '2026-12-10T17:59:00Z', summary: null }, now)).toBe('pending');
    expect(summaryView({ summary_status: 'pending', summary_requested_at: '2026-12-10T17:00:00Z', summary: null }, now)).toBe('unavailable');
    expect(summaryView({ summary_status: 'ready', summary_requested_at: null, summary: 'x' }, now)).toBe('ready');
    expect(summaryView({ summary_status: 'failed', summary_requested_at: null, summary: null }, now)).toBe('unavailable');
  });

  it('times are shown in Central time, across DST', () => {
    expect(fmtDayTime(new Date('2026-12-14T23:30:00Z'), TZ)).toBe('Mon Dec 14 · 5:30 PM CT');
    expect(fmtDayTime(new Date('2027-03-15T22:30:00Z'), TZ)).toBe('Mon Mar 15 · 5:30 PM CT');
    expect(fmtDayTime(new Date('2026-11-02T23:30:00Z'), TZ)).toBe('Mon Nov 2 · 5:30 PM CT');
    expect(fmtCutoff(new Date('2026-12-12T06:00:00Z'), TZ)).toBe('Friday 11:59 PM');
    expect(fmtCutoff(new Date('2027-03-13T06:00:00Z'), TZ)).toBe('Friday 11:59 PM');
    expect(fmtWeekdayTime(new Date('2026-12-10T17:20:00Z'), TZ)).toBe('Thu 11:20 AM');
    expect(fmtTimeLeft(36 * 3600_000)).toBe('About a day and a half left.');
    expect(parseLocalDateTime('2026-12-13T20:00', TZ)?.toISOString()).toBe('2026-12-14T02:00:00.000Z');
  });

  it('copy as text', () => {
    const b = boardFixture('locked');
    const text = rundownText(b.week, picksOf(b.topics), new Date(b.now));
    expect(text.startsWith('WWTB rundown · Mon Dec 14 · 5:30 PM CT\n3 of 5 selected\n')).toBe(true);
    expect(text).toContain('1. Why self-checkout lanes are disappearing\n   Submitted by Jason\n   AI summary: Covers grocery');
    expect(text).toContain('https://example.com/self-checkout');
  });
});

describe('WWTB screens', () => {
  it('signed out: the sign-in card only, with no board name, topics, names or times', () => {
    const html = renderToStaticMarkup(<SignInCard sb={null} onSignedIn={() => {}} />);
    expect(html).toContain('Sign in');
    expect(html).not.toMatch(/Jonathan|Jason|Jayce|Darris|5:30|Newsletter/);
    expect(html).not.toMatch(/What We Talk/i); // the board's name is for the team only
    expect(html).not.toContain('<svg'); // no logo
    expect(html).not.toContain('Team only');
  });

  it('sign-in card: joining is by team code only, not open sign-up', () => {
    const html = renderToStaticMarkup(<SignInCard sb={{} as never} onSignedIn={() => {}} code="ABCD-EFGH" onCreate={() => {}} />);
    expect(html).toContain('Have a team code?');
    expect(html).toContain('Join here');
    expect(html).not.toContain('Create an account');
    expect(html).toContain('Team code <b>ABCD-EFGH</b> is saved');
  });

  it('join form: starts with the code', () => {
    const html = renderToStaticMarkup(<JoinForm sb={{} as never} initialCode="ABCD-EFGH" onJoined={() => {}} onBack={() => {}} />);
    expect(html).toContain('Join with your team code');
    expect(html).toContain('value="ABCD-EFGH"');
    expect(html).toContain('Continue');
    expect(html).toContain('I already have a Poddn account');
    expect(html).not.toContain('type="password"'); // email and password come after the code checks out
  });

  it('signed in but not on the roster: asks for the team code', () => {
    const html = renderToStaticMarkup(<CodeForm who="new@example.com" initial="ABCD-EFGH" error="That code doesn’t work." onRedeem={async () => null} onSignOut={() => {}} />);
    expect(html).toContain('Enter your team code');
    expect(html).toContain('signed in as new@example.com');
    expect(html).toContain('value="ABCD-EFGH"');
    expect(html).toContain('That code doesn’t work.');
    expect(html).toContain('Join the board');
  });

  it('a team code saved in the browser is confirmed before it is used', () => {
    const html = renderToStaticMarkup(<CodeForm who="new@example.com" initial="ABCD-EFGH" confirm onRedeem={async () => null} onSignOut={() => {}} />);
    expect(html).toContain('Use your team code?');
    expect(html).toContain('team code <b>ABCD-EFGH</b> as this account?');
    expect(html).toContain('Yes, join the board');
    expect(html).toContain('Use a different account');
  });

  it('team codes: formatting and the link', () => {
    expect(formatCode(' abcd efgh ')).toBe('ABCD-EFGH');
    expect(formatCode('abcd-efgh')).toBe('ABCD-EFGH');
    expect(formatCode('short')).toBe('short');
    expect(codeLink('ABCD-EFGH')).toBe('https://wwtb.poddn.com/?code=ABCD-EFGH');
  });

  it('open board: status, countdown, your count, add button, summary states, owner actions', () => {
    const html = renderToStaticMarkup(<BoardView board={boardFixture('open')} base="" filter={{ kind: 'all' }} />);
    expect(html).toContain('Closes Friday<br/>11:59 PM');
    expect(html).toContain('Show Mon Dec 14 · 5:30 PM CT');
    expect(html).toContain('About a day and a half left.');
    expect(html).toContain('You&#x27;ve added 1 of 20 topics');
    expect(html).toContain('Top 5 so far');
    expect(html).toContain('href="/new"');
    expect(html).toContain('Summarizing…');
    expect(html).toContain('Summary unavailable.');
    expect(html).toContain('link couldn’t be read');
    expect(html).toContain('href="/edit/4"');
    expect(html).toContain('rel="noopener noreferrer nofollow"');
    expect(html).not.toContain('Select</button>');
  });

  it('open board: thumbs-ups sort the board, mark the top 5 and show who', () => {
    const b = boardFixture('open');
    // Topics 1-4 (oldest first: 1, 2, 3, 4). Jonathan (me, id 1) thumbed topic 3.
    const v: Record<number, number[]> = { 1: [2], 2: [3, 4], 3: [1, 2, 4], 4: [] };
    b.topics = b.topics.map((t) => ({ ...t, votes: v[t.id]!.length, voter_ids: v[t.id]! }));
    const html = renderToStaticMarkup(<BoardView board={b} base="" filter={{ kind: 'all' }} actions={noopActions} />);
    const order = [...html.matchAll(/<article class="tc[^"]*" data-topic-id="(\d+)"/g)].map((m) => Number(m[1]));
    expect(order.slice(0, 4)).toEqual([3, 2, 1, 4]);
    expect(html).toContain('Top 5 · 1');
    expect(html).toContain('Top 5 · 3');
    expect(html).not.toContain('Top 5 · 4'); // no thumbs-ups, not in the top 5
    expect(html).toMatch(/class="thumb on" aria-pressed="true" aria-label="Thumbs-up “Why self-checkout lanes are disappearing” \(3 thumbs-ups\)"/);
    expect(html).toContain('you, Jason, Darris');
    expect(html).toContain('aria-label="1 thumbs-up"');
    expect(html).toContain('Needs a thumbs-up'); // only three have any
  });

  it('thumbs-ups are read-only once submissions close, and hidden when zero', () => {
    const b = boardFixture('locked', 'Jason');
    b.topics = b.topics.map((t) => ({ ...t, votes: t.id === 7 ? 2 : 0, voter_ids: t.id === 7 ? [1, 3] : [] }));
    const html = renderToStaticMarkup(<BoardView board={b} base="" filter={{ kind: 'all' }} actions={noopActions} />);
    expect(html).toContain('class="thumb ro" aria-label="2 thumbs-ups"');
    expect(html).toContain('Jonathan, Jayce');
    expect(html).not.toContain('aria-pressed="false" aria-label="Thumbs-up');
    expect(html).not.toContain('Top 5 ·');
    expect((html.match(/class="thumb[ "]/g) ?? []).length).toBe(1);
  });

  it('top five: most thumbs-ups, ties to the one added first, none without a thumbs-up', () => {
    const t = (id: number, votes: number, created_at: string) => ({ ...boardFixture('open').topics[0]!, id, votes, created_at });
    const topics = [t(1, 2, '2026-12-09T03:00:00Z'), t(2, 0, '2026-12-09T01:00:00Z'), t(3, 5, '2026-12-09T09:00:00Z'), t(4, 2, '2026-12-09T02:00:00Z'), t(5, 1, '2026-12-09T04:00:00Z'), t(6, 1, '2026-12-09T05:00:00Z'), t(7, 1, '2026-12-09T06:00:00Z')];
    expect(topFive(topics).map((x) => x.id)).toEqual([3, 4, 1, 5, 6]);
    expect(byVotes(topics).map((x) => x.id)).toEqual([3, 4, 1, 5, 6, 7, 2]);
    expect(topFive(topics.map((x) => ({ ...x, votes: 0 })))).toEqual([]);
    expect(MAX_TOPICS_PER_PERSON).toBe(20);
  });

  it('a thumbs-up calls the API with the topic', async () => {
    const calls: unknown[] = [];
    const sb = { rpc: async (fn: string, args: unknown) => (calls.push([fn, args]), { data: 3, error: null }) };
    expect(await createWwtbApi(sb as never).vote(9, true)).toBe(3);
    expect(calls).toEqual([['wwtb_vote', { p_topic: 9, p_on: true }]]);
  });

  it('locked board: Select buttons, numbered picks, "Five already selected" when full', () => {
    const b = boardFixture('locked', 'Jason');
    let html = renderToStaticMarkup(<BoardView board={b} base="" filter={{ kind: 'all' }} />);
    expect(html).toContain('Pick the five');
    expect(html).toContain('3 of 5 selected');
    expect(html).toContain('Selected · 1');
    expect(html).toMatch(/>Select<\/button>/);
    expect(html).toContain('Open slot');
    const full = { ...b, topics: b.topics.map((t, i) => ({ ...t, position: i < 5 ? i + 1 : null })) };
    html = renderToStaticMarkup(<BoardView board={full} base="" filter={{ kind: 'all' }} />);
    expect(html).toContain('Five already selected');
    expect(html).not.toContain('Remove');
  });

  it('after the show: read-only, says when the next board opens', () => {
    const html = renderToStaticMarkup(<BoardView board={boardFixture('archived')} base="" filter={{ kind: 'all' }} />);
    expect(html).toContain('This week is done');
    expect(html).toContain('A new board opens Tue Dec 15 · 12:00 AM CT.');
    expect(html).not.toMatch(/>Select<\/button>/);
  });

  it('a stale or plain-text title renders as text, never HTML', () => {
    const b = boardFixture('open');
    b.topics[0] = { ...b.topics[0]!, title: '<img src=x onerror=alert(1)>', link: 'javascript:alert(1)' };
    const html = renderToStaticMarkup(<BoardView board={b} base="" filter={{ kind: 'all' }} />);
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).not.toContain('href="javascript:');
  });

  it('rundown, past weeks, add topic and admin render', () => {
    const b = boardFixture('locked');
    expect(renderToStaticMarkup(<RundownView week={b.week} picks={picksOf(b.topics)} now={new Date(b.now)} onMove={async () => {}} />)).toContain('Move up');
    expect(renderToStaticMarkup(<PastListView weeks={pastWeeksFixture()} base="" />)).toContain('12 topics · 5 selected');
    expect(renderToStaticMarkup(<PastWeekView data={pastWeekFixture()} base="" />)).toContain('All topics');
    const form = renderToStaticMarkup(<TopicForm mode="new" base="" cutoffText="Friday 11:59 PM" heading="Add a topic" subline="x" />);
    expect(form).toContain('One link.');
    // Only context and a link, both optional: no title box and nothing required.
    expect(form).toContain('>Context <');
    expect(form).not.toContain('id="title"');
    expect(form).not.toContain('required');
    const admin = renderToStaticMarkup(<AdminView roster={rosterFixture()} board={b} events={eventsFixture()} base="" />);
    expect(admin).toContain('[account needed]');
    expect(admin).toContain('Link account');
    expect(admin).toContain('Create code'); // unlinked rows
    expect(admin).toContain('New code'); // a code is out
    expect(admin).toContain('Code sent · Dec 5 · not used yet');
    expect(admin).not.toContain('There are no separate codes');
    expect(admin).toContain('is this Jay Henry?');
    expect(admin).toContain('Selected “A defense of the group project” as 3');
  });
});

describe('WWTB topics without a typed title', () => {
  it('hides the context when it is just the automatic heading, and shows a link-only topic', () => {
    const b = boardFixture('open');
    const t0 = b.topics[0]!;
    b.topics = [
      { ...t0, id: 901, title: 'Short note', title_auto: true, description: 'Short note' },
      { ...t0, id: 902, title: 'example.com', title_auto: true, description: '', link: 'https://example.com/a' },
    ];
    const html = renderToStaticMarkup(<BoardView board={b} base="" filter={{ kind: 'all' }} />);
    expect(html.match(/Short note/g)).toHaveLength(1); // the heading only, not repeated as a paragraph
    expect(html).toContain('example.com');
    expect(html).not.toMatch(/<p class="ds"[^>]*><\/p>/);
  });
});

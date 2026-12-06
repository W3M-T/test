import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import robots from '@/app/robots';
import { metadata as adminMeta } from '@/app/admin/page';
import { ContentView, EventList, HealthView, OverviewView } from '@/components/admin/AdminConsole';
import { rampIndex } from '@/components/admin/charts';
import { createAdminApi } from '@/lib/admin/client';
import { compact, dayLabel, delta, deviceSummary, eventSentence, niceTicks, pct } from '@/lib/admin/format';
import type { EventKind } from '@/lib/admin/types';
import { appEventsFixture, contentFixture, eventsFixture, overviewFixture } from './admin-fixtures';

const MIGRATIONS = path.resolve(__dirname, '../../../supabase/migrations');
const adminSql = ['20261206000008_admin_dashboard.sql', '20261206000009_admin_app_events.sql']
  .map((f) => readFileSync(path.join(MIGRATIONS, f), 'utf8')).join('\n');

describe('admin formatting', () => {
  it('compacts numbers: full under 10,000, K/M above', () => {
    expect(compact(0)).toBe('0');
    expect(compact(1284)).toBe('1,284');
    expect(compact(9999)).toBe('9,999');
    expect(compact(12_900)).toBe('12.9K');
    expect(compact(250_000)).toBe('250K');
    expect(compact(4_200_000)).toBe('4.2M');
    expect(compact(null)).toBe('0');
    expect(compact(Number.NaN)).toBe('0');
  });

  it('percentages and deltas say what changed vs the previous period', () => {
    expect(pct(1, 3)).toBe('33%');
    expect(pct(1, 200)).toBe('0.5%');
    expect(pct(5, 0)).toBe('0%');
    expect(delta(310, 250, 30)).toEqual({ text: '+24%', dir: 'up', label: 'vs previous 30 days' });
    expect(delta(640, 700, 30)).toMatchObject({ text: '-8.6%', dir: 'down' });
    expect(delta(150, 150, 7)).toMatchObject({ text: 'No change', dir: 'flat' });
    expect(delta(12, 0, 7)).toMatchObject({ text: '+12 new', dir: 'up' });
  });

  it('labels calendar days without shifting them across time zones', () => {
    expect(dayLabel('2026-11-06')).toBe('Nov 6');
    expect(dayLabel('2026-12-31')).toBe('Dec 31');
  });

  it('y-axis ticks are clean, start at 0 and cover the max', () => {
    for (const max of [0, 1, 2, 3, 4, 7, 10, 19, 47, 99, 101, 250, 999, 1234, 98_765]) {
      const t = niceTicks(max);
      expect(t[0]).toBe(0);
      expect(t[t.length - 1]!).toBeGreaterThanOrEqual(max);
      expect(t.length).toBeLessThanOrEqual(5);
      expect(t.length).toBeGreaterThanOrEqual(2);
      expect(t.every((v) => Number.isInteger(v))).toBe(true);
      const steps = new Set(t.slice(1).map((v, i) => v - t[i]!));
      expect(steps.size).toBe(1);
    }
  });

  it('retention cells use 4 equal bands and leave 0% unfilled', () => {
    expect(rampIndex(0)).toBe(-1);
    expect(rampIndex(0.01)).toBe(0);
    expect(rampIndex(0.25)).toBe(0);
    expect(rampIndex(0.26)).toBe(1);
    expect(rampIndex(0.5)).toBe(1);
    expect(rampIndex(0.75)).toBe(2);
    expect(rampIndex(0.76)).toBe(3);
    expect(rampIndex(1)).toBe(3);
  });

  it('describes devices without echoing raw user agents', () => {
    expect(deviceSummary('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1')).toBe('Safari on iPhone');
    expect(deviceSummary('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36')).toBe('Chrome on Mac');
    expect(deviceSummary('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge on Windows');
    expect(deviceSummary('okhttp/4.12.0')).toBe('Poddn app');
    expect(deviceSummary(null)).toBe('Unknown device');
  });

  it('has a sentence for every event kind, and never names an anonymous author', () => {
    const kinds: EventKind[] = ['joined', 'confirmed_email', 'finished_profile', 'posted', 'listened', 'commented', 'liked', 'saved', 'shared',
      'followed', 'blocked', 'blocked_anonymous', 'reported', 'moderated', 'changed_username', 'paired_device'];
    for (const kind of kinds) expect(eventSentence({ kind, detail: {} })).not.toBe(kind);
    expect(eventSentence({ kind: 'posted', detail: { title: 'Night feeds', status: 'held' } })).toBe('posted “Night feeds” (held)');
    expect(eventSentence({ kind: 'posted', detail: { title: null, reply: true } })).toBe('replied with an untitled pod');
    expect(eventSentence({ kind: 'listened', detail: { title: 'X', seconds: 42, completed: true } })).toBe('listened to “X” for 42s, to the end');
    expect(eventSentence({ kind: 'reported', detail: { target_type: 'blurb', reason: 'spam' } })).toBe('reported a pod for spam or scam');
    expect(eventSentence({ kind: 'blocked_anonymous', detail: { handle: 'should_not_show' } })).toBe('blocked an anonymous poster');
  });
});

describe('admin data access', () => {
  function fakeSb(result: { data?: unknown; error?: { message: string } | null } = {}) {
    const rpc = vi.fn(async () => ({ data: result.data ?? null, error: result.error ?? null }));
    return { sb: { rpc } as unknown as SupabaseClient, rpc };
  }

  it('calls each admin RPC with the right arguments', async () => {
    const { sb, rpc } = fakeSb({ data: { total: 0, rows: [] } });
    const api = createAdminApi(sb);
    await api.overview(30, 'America/Chicago');
    await api.appEvents(7, 'UTC');
    await api.people({ query: '  maya ', sort: 'active' });
    await api.person('p1', 'UTC');
    await api.events({ user: 'p1', before: '2026-12-01T00:00:00Z', kinds: ['posted'] });
    await api.events({ kinds: [] });
    await api.content(90, 'UTC');
    expect(rpc.mock.calls).toEqual([
      ['admin_overview', { p_days: 30, p_tz: 'America/Chicago' }],
      ['admin_app_events', { p_days: 7, p_tz: 'UTC' }],
      ['admin_people', { p_query: 'maya', p_sort: 'active', p_limit: 50, p_offset: 0 }],
      ['admin_person', { p_id: 'p1', p_tz: 'UTC' }],
      ['admin_events', { p_user: 'p1', p_limit: 100, p_before: '2026-12-01T00:00:00Z', p_kinds: ['posted'] }],
      ['admin_events', { p_user: null, p_limit: 100, p_before: null, p_kinds: null }],
      ['admin_content', { p_days: 90, p_tz: 'UTC' }],
    ]);
  });

  it('surfaces the database refusal ("Admins only.") instead of showing empty data', async () => {
    const { sb } = fakeSb({ error: { message: 'Admins only.' } });
    await expect(createAdminApi(sb).overview(30, 'UTC')).rejects.toThrow('Admins only.');
    const ok = fakeSb({ data: null });
    expect(await createAdminApi(ok.sb).amIAdmin()).toBe(false);
    expect(await createAdminApi(fakeSb({ data: true }).sb).amIAdmin()).toBe(true);
  });
});

describe('admin views', () => {
  it('overview shows the headline numbers, trends, activation and retention', () => {
    const html = renderToStaticMarkup(<OverviewView ov={overviewFixture()} events={appEventsFixture()} />);
    expect(html).toContain('Members');
    expect(html).toContain('1,284');
    expect(html).toContain('+24%');
    expect(html).toContain('New sign-ups per day');
    expect(html).toContain('Pods posted per day');
    expect(html).toContain('How far people get');
    expect(html).toContain('Do people come back?');
    expect(html).toContain('Week of Oct 19');
    expect(html).toContain('75%'); // 30 of 40 came back in week 1
    expect(html).toContain('Moms');
    expect(html).toContain('Venting');
    expect(html).toContain('People opening Poddn per day');
    // single-series charts carry no legend; two-series charts do
    expect((html.match(/class="adm-legend"/g) ?? []).length).toBe(2);
    // columns are capped at 24px wide
    const bars = [...html.matchAll(/<path d="M([\d.]+),[\d.]+V[\d.]+(?:Q[\d.]+,[\d.]+ ([\d.]+),[\d.]+)?H([\d.]+)/g)];
    expect(bars.length).toBeGreaterThan(30);
    for (const m of bars) {
      const x0 = Number(m[1]); const r = m[2] ? Number(m[2]) - x0 : 0; const x1 = Number(m[3]) + r;
      expect(x1 - x0).toBeLessThanOrEqual(24.001);
    }
  });

  it('content lists anonymous pods without an author', () => {
    const html = renderToStaticMarkup(<ContentView c={contentFixture()} onOpen={() => {}} />);
    expect(html).toContain('Night feeds at 3am');
    expect(html).toContain('@maya');
    expect(html).toContain('Something hard to say');
    expect(html).toContain('Anonymous');
    expect(html).toContain('Possible child identifying details');
  });

  it('activity never shows who an anonymous block was against', () => {
    const html = renderToStaticMarkup(<EventList events={eventsFixture()} />);
    expect(html).toContain('blocked an anonymous poster');
    expect(html).toContain('This worked for us too!');
    expect(html).toContain('followed @sam');
  });

  it('health flags an overdue report queue and a slow worker queue', () => {
    const html = renderToStaticMarkup(<HealthView ov={overviewFixture()} />);
    expect(html).toMatch(/adm-status critical[^]*?Open reports/);
    expect(html).toMatch(/adm-status warning[^]*?Worker queue/);
    expect(html).toContain('ffmpeg exited with code 1');
    expect(html).toContain('$11.23');
  });
});

describe('admin privacy and access rules', () => {
  it('the admin SQL never reads date of birth', () => {
    const code = adminSql.replace(/--.*$/gm, '');
    expect(code).not.toMatch(/user_private|birthdate|date_of_birth/i);
  });

  it('every admin function checks the admin role and is closed to signed-out callers', () => {
    const fns = [...adminSql.matchAll(/create or replace function public\.(admin_(?:overview|people|events|person|content|app_events))\(/g)].map((m) => m[1]!);
    expect(new Set(fns)).toEqual(new Set(['admin_overview', 'admin_people', 'admin_events', 'admin_person', 'admin_content', 'admin_app_events']));
    for (const fn of fns) {
      const body = adminSql.split(`create or replace function public.${fn}(`)[1]!.split('end $$;')[0]!;
      expect(body, fn).toContain('security definer');
      expect(body, fn).toContain('perform public.require_admin();');
      expect(adminSql, fn).toMatch(new RegExp(`revoke execute on function public\\.${fn}\\([^)]*\\) from public, anon;`));
    }
    for (const helper of ['admin_activity', 'admin_last_active', 'is_admin', 'require_admin']) {
      expect(adminSql).toMatch(new RegExp(`revoke execute on function public\\.${helper}\\([^)]*\\) from public, anon, authenticated;`));
    }
  });

  it('per-person queries leave anonymous pods out', () => {
    const person = adminSql.split('create or replace function public.admin_person(')[1]!.split('end $$;')[0]!;
    for (const line of person.split('\n').filter((l) => l.includes('from public.blurbs'))) expect(line).toContain('not is_anonymous');
    const lastActive = adminSql.split('create or replace function public.admin_last_active(')[1]!.split('$$;')[0]!;
    expect(lastActive).toMatch(/from public\.blurbs where author_id = p_uid and not is_anonymous/);
    const activity = adminSql.split('create or replace function public.admin_activity(')[1]!.split('$$;')[0]!;
    expect(activity).toMatch(/from public\.blurbs b where not b\.is_anonymous/);
    const events = adminSql.split('create or replace function public.admin_events(')[1]!.split('end $$;')[0]!;
    expect(events).toMatch(/from public\.blurbs b where not b\.is_anonymous/);
  });

  it('/admin is kept out of search engines', () => {
    expect(adminMeta.robots).toMatchObject({ index: false, follow: false });
    const rules = robots().rules;
    for (const r of Array.isArray(rules) ? rules : [rules]) expect(r.disallow).toContain('/admin');
  });
});

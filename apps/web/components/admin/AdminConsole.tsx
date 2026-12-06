'use client';
/**
 * Admin dashboard: who joined, what they did, how it's trending, and whether the service is
 * healthy. Only accounts with the admin role get data; the database enforces that
 * (require_admin), this page just asks. Anonymous pods are never tied to a person here.
 */
import { MODERATION_SLA_HOURS } from '@poddn/core';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SignInPanel } from '@/components/SignInPanel';
import { createAdminApi, type AdminApi, viewerTimeZone } from '@/lib/admin/client';
import {
  ago, categoryName, compact, dateTime, dayLabel, delta, deviceName, deviceSummary, duration, EVENT_GROUPS, eventExtra, eventSentence,
  pct, sourceName, STATUS_LABEL, tagName, usd, weekLabel,
} from '@/lib/admin/format';
import type { AdminEvent, AppEvents, ContentData, Overview, PeopleSort, PersonDetail, PersonRow } from '@/lib/admin/types';
import { browserSupabase } from '@/lib/client-data';
import { ChartCard, CohortGrid, Columns, DataTable, HBars, seriesTable, SERIES_COLORS, StatTile, StatusTile, type Tone } from './charts';

type Tab = 'overview' | 'people' | 'activity' | 'content' | 'health';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'people', label: 'People' }, { id: 'activity', label: 'Activity' },
  { id: 'content', label: 'Content' }, { id: 'health', label: 'Health' },
];
const RANGES = [7, 30, 90] as const;

// ------------------------------------------------------------------ entry: auth + role gate
export function AdminConsole({ sb: injected }: { sb?: SupabaseClient | null } = {}) {
  const sb = injected === undefined ? browserSupabase() : injected;
  const api = useMemo<AdminApi | null>(() => (sb ? createAdminApi(sb) : null), [sb]);
  const [phase, setPhase] = useState<'auth' | 'checking' | 'denied' | 'ready' | 'error'>('auth');
  const [user, setUser] = useState<User | null>(null);
  const [error, setError] = useState<string | null>(null);

  const onSignedIn = useCallback((u: User) => {
    setUser(u);
    setPhase('checking');
    api!.amIAdmin()
      .then((ok) => setPhase(ok ? 'ready' : 'denied'))
      .catch((e: Error) => { setError(e.message); setPhase('error'); });
  }, [api]);
  const signOut = sb ? () => void sb.auth.signOut().then(() => location.reload()) : undefined;

  if (phase === 'ready' && api) return <Dashboard api={api} who={user?.email ?? 'admin'} onSignOut={signOut} />;

  return (
    <main className="center-wrap">
      <div className="glass form-card">
        <span className="eyebrow">Admin</span>
        <h1>Poddn dashboard</h1>
        {phase === 'auth' && sb && <SignInPanel sb={sb} onSignedIn={onSignedIn} intro="Log in with the admin account. Only accounts with the admin role can see this dashboard." />}
        {phase === 'auth' && !sb && <div className="notice err">Supabase isn’t configured for this deployment.</div>}
        {phase === 'checking' && <p className="muted">Checking your role…</p>}
        {phase === 'denied' && (
          <>
            <div className="notice">You’re signed in as <b>{user?.email}</b>, but this account isn’t an admin.</div>
            <button className="btn btn-glass" onClick={signOut}>Sign out</button>
          </>
        )}
        {phase === 'error' && <div className="notice err" role="alert">{error}</div>}
      </div>
    </main>
  );
}

// ------------------------------------------------------------------ dashboard shell
function Dashboard({ api, who, onSignOut }: { api: AdminApi; who: string; onSignOut?: () => void }) {
  const tz = useMemo(() => viewerTimeZone(), []);
  const [tab, setTab] = useState<Tab>('overview');
  const [days, setDays] = useState<number>(30);
  const [ov, setOv] = useState<Overview | null>(null);
  const [events, setEvents] = useState<AppEvents | null>(null);
  const [content, setContent] = useState<ContentData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [person, setPerson] = useState<string | null>(null);
  const [stamp, setStamp] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [o, e, c] = await Promise.all([api.overview(days, tz), api.appEvents(days, tz), api.content(days, tz)]);
      setOv(o); setEvents(e); setContent(c);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api, days, tz]);
  useEffect(() => { void load(); }, [load]);

  const refresh = () => { setStamp((s) => s + 1); void load(); };
  const ranged = tab === 'overview' || tab === 'content';

  return (
    <div className="adm">
      <header className="mod-top adm-top">
        <div className="mod-title"><b>Poddn admin</b></div>
        <nav className="mod-tabs" role="tablist" aria-label="Sections">
          {TABS.map((t) => (
            <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </nav>
        <div className="mod-who">
          <span className="faint adm-who">{who}</span>
          <button className="btn btn-glass btn-sm" onClick={refresh} disabled={loading}>{loading ? 'Loading…' : 'Refresh'}</button>
          {onSignOut && <button className="btn btn-glass btn-sm" onClick={onSignOut}>Sign out</button>}
        </div>
      </header>

      <div className="adm-filters">
        {ranged && (
          <div className="adm-seg" role="group" aria-label="Date range">
            {RANGES.map((r) => <button key={r} type="button" aria-pressed={days === r} className={days === r ? 'on' : ''} onClick={() => setDays(r)}>Last {r} days</button>)}
          </div>
        )}
        <span className="faint">Days are in {tz.replace(/_/g, ' ')}{ov ? ` · updated ${ago(ov.generated_at)}` : ''}</span>
      </div>

      {error && <div className="notice err adm-flash" role="alert">{error}</div>}

      <main className={`adm-body${loading && ov ? ' adm-loading' : ''}`} aria-busy={loading}>
        {!ov && loading && <p className="adm-empty">Loading the dashboard…</p>}
        {ov && tab === 'overview' && <OverviewView ov={ov} events={events} />}
        {tab === 'people' && <PeopleView key={stamp} api={api} onOpen={setPerson} />}
        {tab === 'activity' && <ActivityView key={stamp} api={api} onOpen={setPerson} />}
        {content && tab === 'content' && <ContentView c={content} onOpen={setPerson} />}
        {ov && tab === 'health' && <HealthView ov={ov} />}
      </main>

      {person && <PersonDrawer api={api} id={person} tz={tz} onClose={() => setPerson(null)} onOpen={setPerson} />}
    </div>
  );
}

// ------------------------------------------------------------------ overview
export function OverviewView({ ov, events }: { ov: Overview; events: AppEvents | null }) {
  const { kpis: k, totals: t, days } = ov;
  const s = ov.series;
  const d = s.map((x) => x.day);
  const col = (label: string, pick: (x: Overview['series'][number]) => number) => ({ label, values: s.map(pick) });
  const daily = (name: string, field: 'n' | 'people') => {
    const m = new Map((events?.daily ?? []).filter((e) => e.name === name).map((e) => [e.day, e[field]]));
    return d.map((day) => m.get(day) ?? 0);
  };
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

  const signups = [col('Sign-ups', (x) => x.signups)];
  const active = [col('Active people', (x) => x.active)];
  const pods = [col('Named', (x) => x.pods - x.pods_anonymous), col('Anonymous', (x) => x.pods_anonymous)];
  const listens = [col('Signed in', (x) => x.listens - x.listens_anonymous), col('Signed out', (x) => x.listens_anonymous)];
  const interactions = [col('Interactions', (x) => x.likes + x.comments + x.follows + x.saves + x.shares)];
  const opens = [{ label: 'People who opened Poddn', values: daily('app_open', 'people') }];
  const recs = [{ label: 'Recordings started', values: daily('record_start', 'n') }];
  const per = (f: keyof Overview['series'][number]) => sum(s.map((x) => Number(x[f])));
  const legend = (a: string, b: string) => [{ label: a, color: SERIES_COLORS[0] }, { label: b, color: SERIES_COLORS[1] }];

  const a = ov.activation;
  const steps: [string, number][] = [
    ['Confirmed their email', a.confirmed], ['Finished their profile', a.profile], ['Listened while signed in', a.listened],
    ['Liked, commented, followed or saved', a.engaged], ['Posted a pod', a.posted], ['Came back on a later day', a.returned],
  ];
  const kc = (rows: { key: string; n: number }[], name: (k: string) => string, of?: number) =>
    rows.map((r) => ({ key: r.key, label: name(r.key), n: r.n, tip: of ? `${pct(r.n, of)} of ${compact(of)}` : undefined }));

  return (
    <div className="adm-stack">
      <section className="adm-tiles" aria-label="Key numbers">
        <StatTile hero label="Members" value={compact(t.members)}
          sub={<>{compact(t.confirmed)} confirmed · {compact(t.onboarded)} finished profile{t.staff ? ` · ${t.staff} staff` : ''}</>} />
        <StatTile label={`New sign-ups, last ${days} days`} value={compact(k.signups)} delta={delta(k.signups, k.signups_prev, days)} sub={`${k.signups_today} today`} />
        <StatTile label={`Active people, last ${days} days`} value={compact(k.active)} delta={delta(k.active, k.active_prev, days)} sub="Did anything while signed in" />
        <StatTile label="Active today" value={compact(k.dau)} sub={`${compact(k.wau)} in 7 days · ${compact(k.mau)} in 30 days · ${pct(k.dau, k.mau)} of monthly come daily`} />
        <StatTile label={`Pods posted, last ${days} days`} value={compact(k.pods)} delta={delta(k.pods, k.pods_prev, days)} sub={`${compact(ov.content.live)} live in total`} />
        <StatTile label={`Listens, last ${days} days`} value={compact(k.listens)} delta={delta(k.listens, k.listens_prev, days)} sub={`${compact(ov.engagement.listen_minutes)} minutes listened all time`} />
      </section>

      <div className="adm-grid">
        <ChartCard title="New sign-ups per day" figure={compact(per('signups'))} table={seriesTable(d, signups)}><Columns days={d} series={signups} label="New sign-ups per day" /></ChartCard>
        <ChartCard title="Active people per day" figure={compact(k.active)} note="Signed in and did anything: opened the app, listened, posted, liked, commented, followed, saved or shared." table={seriesTable(d, active)}>
          <Columns days={d} series={active} label="Active people per day" />
        </ChartCard>
        <ChartCard title="Pods posted per day" figure={compact(per('pods'))} legend={legend('Named', 'Anonymous')} table={seriesTable(d, pods)}><Columns days={d} series={pods} label="Pods posted per day, named and anonymous" /></ChartCard>
        <ChartCard title="Listens per day" figure={compact(per('listens'))} legend={legend('Signed in', 'Signed out')} table={seriesTable(d, listens)}
          note={`${compact(per('listen_minutes'))} minutes listened in this period.`}>
          <Columns days={d} series={listens} label="Listens per day, signed in and signed out" />
        </ChartCard>
        <ChartCard title="Interactions per day" figure={compact(sum(interactions[0]!.values))} table={seriesTable(d, interactions)}
          note={`Likes ${per('likes')} · Comments ${per('comments')} · Follows ${per('follows')} · Saves ${per('saves')} · Shares ${per('shares')}`}>
          <Columns days={d} series={interactions} label="Likes, comments, follows, saves and shares per day" />
        </ChartCard>
        <ChartCard title="People opening Poddn per day" figure={compact(sum(opens[0]!.values))} table={seriesTable(d, opens)}
          note="From the web app, counted since December 6, 2026 (at most once per person per 30 minutes).">
          <Columns days={d} series={opens} label="People who opened Poddn per day" />
        </ChartCard>
        <ChartCard title="Recordings started per day" figure={compact(sum(recs[0]!.values))} table={seriesTable(d, recs)}
          note={`${compact(sum(recs[0]!.values))} started and ${compact(per('pods'))} posted in this period. Counted since December 6, 2026.`}>
          <Columns days={d} series={recs} label="Recordings started per day" />
        </ChartCard>
      </div>

      <div className="adm-grid">
        <ChartCard title="How far people get" figure={`${compact(a.signed_up)} signed up`}
          note="Share of everyone who signed up (all time) who has done each thing. Steps don’t have to happen in order."
          table={{ head: ['Step', 'People', 'Share'], rows: steps.map(([l, n]) => [l, n, pct(n, a.signed_up)]) }}>
          <HBars label="How far people get" max={Math.max(1, a.signed_up)}
            rows={steps.map(([l, n]) => ({ key: l, label: l, n, tip: `${compact(n)} of ${compact(a.signed_up)} people` }))}
            fmt={(r) => pct(r.n, a.signed_up)} empty="No sign-ups yet." />
        </ChartCard>
        <ChartCard title="Do people come back?" note="Each row is the people who signed up that week, and the share active again in each week after. Blank means that week hasn’t happened yet.">
          <CohortGrid cohorts={ov.cohorts} weekLabel={weekLabel} />
        </ChartCard>
      </div>

      <div className="adm-grid three">
        <ChartCard title="Who our members are" note="The parent tags people picked at sign-up." table={{ head: ['Tag', 'Members'], rows: ov.breakdowns.member_tags.map((r) => [tagName(r.key), r.n]) }}>
          <HBars label="Member tags" rows={kc(ov.breakdowns.member_tags, tagName, t.members)} empty="No tags picked yet." />
        </ChartCard>
        <ChartCard title="Pods by category" table={{ head: ['Category', 'Pods'], rows: ov.breakdowns.categories.map((r) => [categoryName(r.key), r.n]) }}>
          <HBars label="Pods by category" rows={kc(ov.breakdowns.categories, categoryName)} />
        </ChartCard>
        <ChartCard title="Top tags on pods" table={{ head: ['Tag', 'Pods'], rows: ov.breakdowns.tags.map((r) => [tagName(r.key), r.n]) }}>
          <HBars label="Top tags on pods" rows={kc(ov.breakdowns.tags, tagName)} />
        </ChartCard>
        <ChartCard title="Where listens come from" table={{ head: ['Source', 'Listens'], rows: ov.breakdowns.listen_sources.map((r) => [sourceName(r.key), r.n]) }}>
          <HBars label="Listen sources" rows={kc(ov.breakdowns.listen_sources, sourceName)} />
        </ChartCard>
        <ChartCard title="Shares by channel" table={{ head: ['Channel', 'Shares'], rows: ov.breakdowns.share_channels.map((r) => [r.key, r.n]) }}>
          <HBars label="Shares by channel" rows={kc(ov.breakdowns.share_channels, (x) => x)} />
        </ChartCard>
        <ChartCard title="App events" note="First-party events from the apps, this period." table={{ head: ['Event', 'Times', 'People'], rows: (events?.totals ?? []).map((e) => [e.name, e.n, e.people]) }}>
          <HBars label="App events" rows={(events?.totals ?? []).map((e) => ({ key: e.name, label: e.name.replace(/_/g, ' '), n: e.n, tip: `${compact(e.people)} people` }))} />
        </ChartCard>
      </div>

      <section className="adm-card">
        <header className="adm-card-head"><div><h3>All-time totals</h3></div></header>
        <DataTable head={['What', 'Count']} rows={[
          ['Pods (all statuses)', ov.content.pods], ['Live pods', ov.content.live], ['Anonymous pods', ov.content.anonymous], ['Voice replies', ov.content.replies],
          ['Minutes of live audio', ov.content.minutes], ['Listens', ov.engagement.listens], ['Signed-out listens', ov.engagement.anonymous_listens],
          ['Likes', ov.engagement.likes], ['Comments', ov.engagement.comments], ['Follows', ov.engagement.follows], ['Saves', ov.engagement.saves],
          ['Shares', ov.engagement.shares], ['Paired devices', ov.breakdowns.devices.reduce((x, r) => x + r.n, 0)],
          ['Suspended accounts', t.suspended], ['Banned accounts', t.banned], ['Deleted accounts', t.deleted],
        ]} />
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ people
function Avatar({ url, name }: { url: string | null; name: string }) {
  return url
    ? <img className="adm-av" src={url} alt="" width={28} height={28} loading="lazy" />
    : <span className="adm-av" aria-hidden="true">{(name.replace(/^@/, '')[0] ?? '?').toUpperCase()}</span>;
}

function StatusChip({ status, role }: { status: PersonRow['status']; role?: string | null }) {
  return (
    <span className="adm-chips">
      <span className={`adm-chip ${status}`}>{STATUS_LABEL[status]}</span>
      {role && role !== 'user' && <span className="adm-chip staff">{role}</span>}
    </span>
  );
}

function PeopleView({ api, onOpen }: { api: AdminApi; onOpen: (id: string) => void }) {
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<PeopleSort>('joined');
  const [rows, setRows] = useState<PersonRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const fetchPage = useCallback(async (offset: number) => {
    const my = ++seq.current;
    setLoading(true);
    setError(null);
    try {
      const r = await api.people({ query, sort, limit: 50, offset });
      if (my !== seq.current) return;
      setTotal(r.total);
      setRows((cur) => (offset ? [...cur, ...r.rows] : r.rows));
    } catch (e) {
      if (my === seq.current) setError((e as Error).message);
    } finally {
      if (my === seq.current) setLoading(false);
    }
  }, [api, query, sort]);

  useEffect(() => {
    const t = setTimeout(() => void fetchPage(0), query ? 250 : 0);
    return () => clearTimeout(t);
  }, [fetchPage, query]);

  return (
    <section className="adm-card">
      <div className="adm-toolbar">
        <input className="adm-input" type="search" placeholder="Search name, @username or email" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search people" />
        <label className="faint">Sort{' '}
          <select className="adm-input" value={sort} onChange={(e) => setSort(e.target.value as PeopleSort)}>
            <option value="joined">Newest first</option>
            <option value="active">Recently active</option>
            <option value="pods">Most pods</option>
            <option value="listens">Most listens</option>
            <option value="name">Username A–Z</option>
          </select>
        </label>
        <span className="faint">{loading ? 'Loading…' : `${compact(total)} ${total === 1 ? 'person' : 'people'}`}</span>
      </div>
      {error && <div className="notice err" role="alert">{error}</div>}
      <div className="adm-table-wrap adm-table-scroll">
        <table className="adm-table adm-people">
          <thead><tr>
            <th scope="col">Person</th><th scope="col">Email</th><th scope="col">Status</th><th scope="col">Joined</th><th scope="col">Last active</th>
            <th scope="col" className="num">Pods</th><th scope="col" className="num">Listens</th><th scope="col" className="num">Likes</th>
            <th scope="col" className="num">Comments</th><th scope="col" className="num">Followers</th><th scope="col">Tags</th>
          </tr></thead>
          <tbody>
            {!loading && rows.length === 0 && <tr><td colSpan={11} className="faint">No one matches.</td></tr>}
            {rows.map((p) => (
              <tr key={p.id} className="adm-click" onClick={() => onOpen(p.id)}>
                <td>
                  <button type="button" className="adm-person" onClick={(e) => { e.stopPropagation(); onOpen(p.id); }}>
                    <Avatar url={p.avatar_url} name={p.handle ?? p.email ?? '?'} />
                    <span><b>{p.handle ? `@${p.handle}` : 'No username yet'}</b>{p.display_name && p.display_name !== p.handle && <span className="faint"> {p.display_name}</span>}</span>
                  </button>
                </td>
                <td className="adm-email">{p.email ?? '—'}</td>
                <td><StatusChip status={p.status} role={p.role} /></td>
                <td title={dateTime(p.joined)}>{ago(p.joined)}</td>
                <td title={dateTime(p.last_active)}>{ago(p.last_active)}</td>
                <td className="num">{p.pods}</td><td className="num">{p.listens}</td><td className="num">{p.likes}</td><td className="num">{p.comments}</td>
                <td className="num">{p.follower_count ?? 0}</td>
                <td className="faint">{(p.topics ?? []).slice(0, 3).map(tagName).join(', ')}{(p.topics?.length ?? 0) > 3 ? '…' : ''}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length < total && <button className="btn btn-glass btn-sm adm-more" disabled={loading} onClick={() => void fetchPage(rows.length)}>Show more</button>}
    </section>
  );
}

// ------------------------------------------------------------------ activity feed
export function EventList({ events, onOpen, showActor = true }: { events: AdminEvent[]; onOpen?: (id: string) => void; showActor?: boolean }) {
  if (!events.length) return <p className="adm-empty">Nothing here yet.</p>;
  return (
    <ol className="adm-events">
      {events.map((e, i) => {
        const extra = eventExtra(e);
        const name = e.handle ? `@${e.handle}` : 'Someone';
        return (
          <li key={`${e.at}-${e.kind}-${i}`}>
            <time dateTime={e.at} title={dateTime(e.at)}>{ago(e.at)}</time>
            <span className="adm-event-body">
              {showActor && (e.user_id && onOpen
                ? <button type="button" className="adm-actor" onClick={() => onOpen(e.user_id!)}><Avatar url={e.avatar_url} name={name} />{name}</button>
                : <b>{name}</b>)}{' '}
              {eventSentence(e)}
              {extra && <span className="adm-event-extra">{extra}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function ActivityView({ api, onOpen }: { api: AdminApi; onOpen: (id: string) => void }) {
  const [group, setGroup] = useState<number | null>(null);
  const [events, setEvents] = useState<AdminEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [more, setMore] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const kinds = group === null ? null : EVENT_GROUPS[group]!.kinds;
  const PAGE = 100;

  const fetchPage = useCallback(async (before: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const page = await api.events({ limit: PAGE, before, kinds });
      setEvents((cur) => (before ? [...cur, ...page] : page));
      setMore(page.length === PAGE);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [api, kinds]);
  useEffect(() => { void fetchPage(null); }, [fetchPage]);

  return (
    <section className="adm-card">
      <div className="adm-toolbar">
        <div className="adm-seg" role="group" aria-label="What to show">
          <button type="button" aria-pressed={group === null} className={group === null ? 'on' : ''} onClick={() => setGroup(null)}>Everything</button>
          {EVENT_GROUPS.map((g, i) => <button key={g.label} type="button" aria-pressed={group === i} className={group === i ? 'on' : ''} onClick={() => setGroup(i)}>{g.label}</button>)}
        </div>
      </div>
      {error && <div className="notice err" role="alert">{error}</div>}
      {loading && !events.length ? <p className="adm-empty">Loading…</p> : <EventList events={events} onOpen={onOpen} />}
      {more && events.length > 0 && (
        <button className="btn btn-glass btn-sm adm-more" disabled={loading} onClick={() => void fetchPage(events[events.length - 1]!.at)}>{loading ? 'Loading…' : 'Load older'}</button>
      )}
      <p className="adm-note">Anonymous pods never appear here: they’re counted in totals only, never tied to a person.</p>
    </section>
  );
}

// ------------------------------------------------------------------ content
function Author({ author, anonymous }: { author: string | null; anonymous: boolean }) {
  if (anonymous) return <span className="adm-chip anon">Anonymous</span>;
  if (!author) return <span className="faint">Deleted account</span>;
  return <a href={`/u/${encodeURIComponent(author)}`} target="_blank" rel="noopener noreferrer">@{author}</a>;
}

export function ContentView({ c, onOpen }: { c: ContentData; onOpen: (id: string) => void }) {
  return (
    <div className="adm-stack">
      <section className="adm-chips adm-status-row" aria-label="Pods by status">
        {['ready', 'processing', 'held', 'failed', 'removed'].map((s) => (
          <span key={s} className="adm-chip">{s === 'ready' ? 'Live' : s[0]!.toUpperCase() + s.slice(1)}: <b>{c.status[s] ?? 0}</b></span>
        ))}
      </section>
      <section className="adm-card">
        <header className="adm-card-head"><div><h3>Most listened, last {c.days} days</h3></div></header>
        <div className="adm-table-wrap adm-table-scroll">
          <table className="adm-table">
            <thead><tr><th scope="col">Pod</th><th scope="col">By</th><th scope="col">Category</th><th scope="col" className="num">Listens</th>
              <th scope="col" className="num">To the end</th><th scope="col" className="num">Minutes</th><th scope="col" className="num">Likes</th><th scope="col" className="num">Comments</th><th scope="col" className="num">Shares</th></tr></thead>
            <tbody>
              {c.top.length === 0 && <tr><td colSpan={9} className="faint">No listens in this period yet.</td></tr>}
              {c.top.map((p) => (
                <tr key={p.id}>
                  <td><a href={`/b/${p.id}`} target="_blank" rel="noopener noreferrer">{p.title || 'Untitled pod'}</a></td>
                  <td><Author author={p.author} anonymous={p.is_anonymous} /></td>
                  <td>{p.topic ? categoryName(p.topic) : '—'}</td>
                  <td className="num">{p.period_listens}</td><td className="num">{pct(p.period_completed, p.period_listens)}</td><td className="num">{p.period_minutes}</td>
                  <td className="num">{p.likes}</td><td className="num">{p.comments}</td><td className="num">{p.shares}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <div className="adm-grid">
        <section className="adm-card">
          <header className="adm-card-head"><div><h3>Top creators</h3></div></header>
          <p className="adm-note">By listens on their named pods. Anonymous pods don’t count toward anyone.</p>
          <div className="adm-table-wrap adm-table-scroll">
            <table className="adm-table">
              <thead><tr><th scope="col">Creator</th><th scope="col" className="num">Live pods</th><th scope="col" className="num">Listens</th><th scope="col" className="num">Likes</th><th scope="col" className="num">Comments</th></tr></thead>
              <tbody>
                {c.creators.length === 0 && <tr><td colSpan={5} className="faint">No live named pods yet.</td></tr>}
                {c.creators.map((p) => (
                  <tr key={p.id}>
                    <td><button type="button" className="adm-person" onClick={() => onOpen(p.id)}><Avatar url={p.avatar_url} name={p.handle} /><b>@{p.handle}</b></button></td>
                    <td className="num">{p.pods}</td><td className="num">{p.listens}</td><td className="num">{p.likes}</td><td className="num">{p.comments}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="adm-card">
          <header className="adm-card-head"><div><h3>Newest pods</h3></div></header>
          <div className="adm-table-wrap adm-table-scroll">
            <table className="adm-table">
              <thead><tr><th scope="col">Pod</th><th scope="col">By</th><th scope="col">Status</th><th scope="col">Posted</th><th scope="col" className="num">Length</th><th scope="col" className="num">Listens</th></tr></thead>
              <tbody>
                {c.recent.length === 0 && <tr><td colSpan={6} className="faint">No pods yet.</td></tr>}
                {c.recent.map((p) => (
                  <tr key={p.id}>
                    <td>{p.status === 'ready' ? <a href={`/b/${p.id}`} target="_blank" rel="noopener noreferrer">{p.title || 'Untitled pod'}</a> : (p.title || 'Untitled pod')}
                      {(p.held_reason || p.processing_error) && <span className="adm-event-extra">{p.held_reason ?? p.processing_error}</span>}</td>
                    <td><Author author={p.author} anonymous={p.is_anonymous} /></td>
                    <td><span className={`adm-chip pod-${p.status}`}>{p.status === 'ready' ? 'Live' : p.status}</span></td>
                    <td title={dateTime(p.created_at)}>{ago(p.created_at)}</td>
                    <td className="num">{duration(p.duration_ms)}</td><td className="num">{p.listens}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ health
export function HealthView({ ov }: { ov: Overview }) {
  const h = ov.health;
  const queued = h.jobs.reduce((a, j) => a + j.queued, 0);
  const oldest = Math.max(0, ...h.jobs.map((j) => j.oldest_queued_minutes ?? 0));
  const failed = h.jobs.reduce((a, j) => a + j.failed_24h, 0);
  const done = h.jobs.reduce((a, j) => a + j.done_24h, 0);
  const queueTone: Tone = oldest > 30 ? 'critical' : oldest > 10 ? 'warning' : 'good';
  const reportTone: Tone = (h.reports_oldest_hours ?? 0) > MODERATION_SLA_HOURS ? 'critical' : h.reports_open > 0 ? 'warning' : 'good';
  const videoShare = h.video_of ? h.video_ready / h.video_of : 1;
  return (
    <div className="adm-stack">
      <section className="adm-tiles" aria-label="Service health">
        <StatusTile label="Worker queue" value={`${queued} waiting`} tone={queueTone} note={queued ? `Oldest waiting ${oldest} min` : `${done} jobs finished in 24h`} />
        <StatusTile label="Failed jobs, last 24h" value={String(failed)} tone={failed ? 'warning' : 'good'} note="Each job retries before it’s marked failed." />
        <StatusTile label="Pods stuck processing" value={String(h.pods_stuck)} tone={h.pods_stuck ? 'critical' : 'good'} note="Still processing after 15 minutes." />
        <StatusTile label="Held for review" value={String(h.pods_held)} tone={h.pods_held ? 'warning' : 'good'} note={<a href="/mod">Open the moderation console</a>} />
        <StatusTile label="Open reports" value={String(h.reports_open)} tone={reportTone}
          note={h.reports_oldest_hours !== null ? `Oldest ${h.reports_oldest_hours}h (goal: under ${MODERATION_SLA_HOURS}h)` : 'Queue clear'} />
        <StatusTile label="Failed pods, last 7 days" value={String(h.pods_failed_7d)} tone={h.pods_failed_7d ? 'warning' : 'good'} />
        <StatusTile label="Share videos ready" value={h.video_of ? pct(h.video_ready, h.video_of) : '—'} tone={videoShare >= 0.9 ? 'good' : 'warning'}
          note={`${h.video_ready} of ${h.video_of} live pods`} />
        <StatusTile label="AI spend" value={usd(h.ai_period_usd)} tone="good" note={`${usd(h.ai_today_usd)} today (UTC) · last ${ov.days} days`} />
      </section>
      <div className="adm-grid">
        <ChartCard title="Jobs by type">
          <DataTable head={['Job', 'Waiting', 'Running', 'Done 24h', 'Failed 24h', 'Oldest waiting (min)']}
            rows={h.jobs.map((j) => [j.type.replace(/_/g, ' '), j.queued, j.running, j.done_24h, j.failed_24h, j.oldest_queued_minutes ?? '—'])} />
        </ChartCard>
        <ChartCard title={`AI spend by kind, last ${ov.days} days`}>
          <DataTable head={['Provider', 'Kind', 'Calls', 'Cost']} rows={h.ai_by_kind.map((r) => [r.provider, r.kind, r.calls, usd(r.usd)])} />
        </ChartCard>
        <ChartCard title="Sign-up and log-in attempts, last 24h" note="Every attempt counts, including ones that were rate-limited.">
          <DataTable head={['Kind', 'Attempts']} rows={h.auth_attempts_24h.map((r) => [r.key.replace(/_/g, ' '), r.n])} />
        </ChartCard>
        <ChartCard title="Latest job errors">
          {h.job_errors.length === 0 ? <p className="adm-empty">No failed jobs.</p> : (
            <ul className="adm-errors">{h.job_errors.map((e, i) => <li key={i}><b>{e.type.replace(/_/g, ' ')}</b> <span className="faint">{ago(e.at)}</span><code>{e.error ?? 'No message'}</code></li>)}</ul>
          )}
        </ChartCard>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ person drawer
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div className="adm-fact"><dt>{label}</dt><dd>{children}</dd></div>;
}

function PersonDrawer({ api, id, tz, onClose, onOpen }: { api: AdminApi; id: string; tz: string; onClose: () => void; onOpen: (id: string) => void }) {
  const [p, setP] = useState<PersonDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let live = true;
    setP(null);
    setError(null);
    api.person(id, tz).then((r) => { if (live) r ? setP(r) : setError('This account no longer exists.'); }).catch((e: Error) => live && setError(e.message));
    return () => { live = false; };
  }, [api, id, tz]);
  useEffect(() => {
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const a = p?.account;
  const s = p?.stats;
  const name = a?.handle ? `@${a.handle}` : 'No username yet';
  return (
    <div className="adm-overlay" onClick={onClose}>
      <aside className="adm-drawer" role="dialog" aria-modal="true" aria-label={a ? `Account ${name}` : 'Account'} onClick={(e) => e.stopPropagation()}>
        <button ref={closeRef} className="mod-x adm-close" onClick={onClose} aria-label="Close">×</button>
        {error && <div className="notice err" role="alert">{error}</div>}
        {!p && !error && <p className="adm-empty">Loading…</p>}
        {p && a && s && (
          <div className="adm-stack">
            <header className="adm-person-head">
              <Avatar url={a.avatar_url} name={name} />
              <div>
                <h2>{name}</h2>
                <p className="faint">{a.display_name && a.display_name !== a.handle ? `${a.display_name} · ` : ''}{a.email ?? 'no email'}</p>
                <StatusChip status={a.status} role={a.role} />
              </div>
            </header>
            {a.bio && <p className="adm-bio">{a.bio}</p>}
            <dl className="adm-facts">
              <Fact label="Joined">{dateTime(a.joined)}</Fact>
              <Fact label="Confirmed email">{a.confirmed_at ? dateTime(a.confirmed_at) : 'Not yet'}</Fact>
              <Fact label="Finished profile">{a.onboarded_at ? dateTime(a.onboarded_at) : 'Not yet'}</Fact>
              <Fact label="Last active">{ago(a.last_active)}</Fact>
              <Fact label="Last log-in">{a.last_sign_in_at ? dateTime(a.last_sign_in_at) : '—'}</Fact>
              <Fact label="Followers / following">{a.followers ?? 0} / {a.following ?? 0}</Fact>
              <Fact label="Strikes">{a.strikes ?? 0}{a.suspended_until && new Date(a.suspended_until) > new Date() ? ` · suspended until ${dateTime(a.suspended_until)}` : ''}</Fact>
              <Fact label="Tags">{a.tags?.length ? a.tags.map(tagName).join(', ') : '—'}</Fact>
              {a.previous_handles.length > 0 && <Fact label="Previous usernames">{a.previous_handles.map((h) => `@${h}`).join(', ')}</Fact>}
            </dl>
            <section className="adm-mini" aria-label="What they did">
              {([
                ['Pods', s.pods], ['Listens', s.listens], ['Minutes listened', s.listen_minutes], ['Finished listening', s.completed],
                ['Likes given', s.likes], ['Comments', s.comments], ['Saves', s.saves], ['Shares', s.shares],
                ['Listens received', s.listens_received], ['Likes received', s.likes_received], ['Reports made', s.reports_made], ['Blocks', s.blocks],
              ] as [string, number][]).map(([l, v]) => <div key={l}><b>{compact(v)}</b><span>{l}</span></div>)}
            </section>
            <ChartCard title="Activity, last 30 days" figure={`${p.daily.filter((x) => x.n > 0).length} active days`} table={seriesTable(p.daily.map((x) => x.day), [{ label: 'Actions', values: p.daily.map((x) => x.n) }])}>
              <Columns days={p.daily.map((x) => x.day)} series={[{ label: 'Actions', values: p.daily.map((x) => x.n) }]} height={120} label="Actions per day, last 30 days" />
            </ChartCard>
            <div className="adm-grid">
              <ChartCard title="Signed in on">
                {p.sessions.length === 0 ? <p className="adm-empty">No active sessions.</p> : (
                  <ul className="adm-list">{p.sessions.map((x, i) => <li key={i}><b>{deviceSummary(x.user_agent)}</b> <span className="faint">seen {ago(x.seen)} · since {dayLabel(x.started.slice(0, 10))}</span></li>)}</ul>
                )}
                {p.devices.length > 0 && <ul className="adm-list">{p.devices.map((x, i) => <li key={i}><b>{deviceName(x.device)}</b> {x.label && <span className="faint">{x.label} · </span>}<span className="faint">paired {ago(x.linked_at)}</span></li>)}</ul>}
              </ChartCard>
              <ChartCard title="App events, last 30 days">
                <DataTable head={['Event', 'Times', 'Last']} rows={p.app_events.map((e) => [e.name.replace(/_/g, ' '), e.n, ago(e.last)])} />
              </ChartCard>
            </div>
            {p.pods.length > 0 && (
              <ChartCard title="Their pods" note="Named pods only. Anonymous pods are never shown here.">
                <DataTable head={['Pod', 'Status', 'Posted', 'Listens', 'Likes', 'Comments']}
                  rows={p.pods.map((x) => [x.title || 'Untitled pod', x.status === 'ready' ? 'Live' : x.status, ago(x.created_at), x.listens, x.likes, x.comments])} />
              </ChartCard>
            )}
            <section className="adm-card">
              <header className="adm-card-head"><div><h3>Timeline</h3></div></header>
              <EventList events={p.timeline} showActor={false} onOpen={onOpen} />
            </section>
          </div>
        )}
      </aside>
    </div>
  );
}

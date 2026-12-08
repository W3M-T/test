'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { fmtCutoff, fmtDayTime, fmtTimeLeft } from '@/lib/wwtb/time';
import type { Board, Topic } from '@/lib/wwtb/types';
import { MAX_PICKS, MAX_TOPICS_PER_PERSON, byVotes, picksOf, topFive } from '@/lib/wwtb/util';
import { Avatar, Segments, StatusPill } from './bits';
import { useCachedState } from '@/lib/wwtb/cache';
import { cacheKey, errorText, href, useWwtb } from './context';
import { Plus } from './icons';
import { Shell } from './Shell';
import { type CardActions, TopicCard } from './TopicCard';

export type Filter = { kind: 'all' } | { kind: 'mine' } | { kind: 'sel' } | { kind: 'person'; id: number };

/** Keeps every screen in step during the meeting: reloads every 10 seconds while visible. */
export function usePolling(load: () => Promise<void>, ms = 10_000) {
  useEffect(() => {
    void load();
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, ms);
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load, ms]);
}

function Chip({ on, onClick, children }: { on: boolean; onClick?: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className={`chip${on ? ' on' : ''}`} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

/** The Board, from the wwtb_board payload. Pure apart from small local UI state. */
export function BoardView({
  board,
  base,
  filter,
  onFilter,
  actions,
}: {
  board: Board;
  base: string;
  filter: Filter;
  onFilter?: (f: Filter) => void;
  actions?: CardActions;
}) {
  const now = new Date(board.now);
  const { week, topics, me } = board;
  const tz = week.tz;
  const status = week.status;
  const locksAt = new Date(week.locks_at);
  const mine = topics.filter((t) => me.member_id !== null && t.member_id === me.member_id);
  const picks = picksOf(topics);
  const full = picks.length >= MAX_PICKS;
  // Most thumbs-ups first (ties: added first), the order the five are filled in.
  const top = topFive(topics);
  const topRank = new Map(top.map((t, i) => [t.id, i + 1]));
  const names = new Map(board.members.map((m) => [m.id, m.name]));
  const nameOf = (id: number) => names.get(id);
  const shown = byVotes(topics).filter((t: Topic) => {
    if (filter.kind === 'mine') return me.member_id !== null && t.member_id === me.member_id;
    if (filter.kind === 'sel') return t.position !== null;
    if (filter.kind === 'person') return t.member_id === filter.id;
    return true;
  });
  const people = [...new Map(topics.map((t) => [t.member_id, { id: t.member_id, name: t.member_name, hue: t.member_hue }])).values()];

  const showLine = `Show ${fmtDayTime(new Date(week.show_at), tz)}`;
  const cutoff = fmtCutoff(locksAt, tz);
  const [cutDay, ...cutRest] = cutoff.split(' ');
  const isMember = me.member_id !== null;
  const canAdd = status === 'open' && isMember && mine.length < MAX_TOPICS_PER_PERSON;
  const nextBoard = fmtDayTime(new Date(week.rollover_at), tz);
  const headline =
    status === 'open' ? (
      <>
        Closes {cutDay}
        <br />
        {cutRest.join(' ')}
      </>
    ) : status === 'locked' ? (
      'Pick the five'
    ) : (
      'This week is done'
    );
  const subline =
    status === 'open'
      ? fmtTimeLeft(locksAt.getTime() - now.getTime())
      : status === 'locked'
        ? `Submissions closed ${cutoff}.`
        : `The board is read-only. A new board opens ${nextBoard}.`;

  const addButton = canAdd ? (
    <Link href={href(base, '/new')} className="btn bp bl bw">
      <Plus />
      Add a topic
    </Link>
  ) : status === 'open' && isMember ? (
    <button type="button" className="btn bp bl bw" disabled>
      You&apos;ve added {MAX_TOPICS_PER_PERSON} topics
    </button>
  ) : null;

  const f = (x: Filter) => () => onFilter?.(x);
  const chipsOpen = (
    <>
      <Chip on={filter.kind === 'all'} onClick={f({ kind: 'all' })}>
        All
      </Chip>
      {isMember ? (
        <Chip on={filter.kind === 'mine'} onClick={f({ kind: 'mine' })}>
          Mine
        </Chip>
      ) : null}
    </>
  );
  const chipsSelecting = (
    <>
      <Chip on={filter.kind === 'all'} onClick={f({ kind: 'all' })}>
        All {topics.length}
      </Chip>
      <Chip on={filter.kind === 'sel'} onClick={f({ kind: 'sel' })}>
        Selected {picks.length}
      </Chip>
    </>
  );
  const personChips = people.map((p) => (
    <Chip key={p.id} on={filter.kind === 'person' && filter.id === p.id} onClick={f({ kind: 'person', id: p.id })}>
      <Avatar name={p.name} hue={p.hue} size={24} />
      {p.name}
    </Chip>
  ));

  const empty = (
    <div className="tc empty">
      {topics.length === 0 ? (
        <>
          <b>No topics yet</b>
          <span className="ds">{status === 'open' ? `Be the first. Topics can be added until ${cutoff}.` : 'Nothing was submitted this week.'}</span>
        </>
      ) : (
        <>
          <b>Nothing matches this filter</b>
          <button type="button" className="lk" style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }} onClick={f({ kind: 'all' })}>
            Show all topics
          </button>
        </>
      )}
    </div>
  );

  return (
    <>
      {!isMember ? (
        <div className="nt" style={{ margin: '16px 16px 0' }} role="status">
          You’re viewing as the admin. Link your account to your roster row in Admin to add and pick topics.
        </div>
      ) : null}
      {/* ---------- Phone ---------- */}
      <div className="only-phone" style={{ display: 'flex', flexDirection: 'column' }}>
        <section className="gl" style={{ margin: '16px 16px 0', padding: 20, display: 'flex', flexDirection: 'column', gap: 14 }} aria-label="This week">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px 12px', flexWrap: 'wrap' }}>
            <StatusPill status={status} />
            <span className="t3" style={{ fontSize: 13, fontWeight: 600 }}>
              {showLine}
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <h1 style={{ fontSize: 28, lineHeight: 1.1, fontWeight: 800, letterSpacing: '-.03em' }}>{headline}</h1>
            <p className="ds">{subline}</p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Segments filled={status === 'open' ? top.length : picks.length} />
            <div style={{ fontSize: 14, fontWeight: 700 }}>
              {status === 'open' ? `Top 5 so far: ${top.length ? top.length : 'none yet'}` : `${picks.length} of ${MAX_PICKS} selected`}
            </div>
            {status === 'open' ? (
              <p className="ds" style={{ fontSize: 14 }}>
                {isMember ? `You've added ${mine.length} of ${MAX_TOPICS_PER_PERSON} topics. ` : ''}Thumbs-up the ones you want. The five with the most go in the
                rundown when submissions close.
              </p>
            ) : null}
          </div>
          {status !== 'open' ? (
            <Link href={href(base, '/rundown')} className="btn bg bw">
              View rundown
            </Link>
          ) : null}
        </section>
        {addButton ? <div style={{ margin: '16px 16px 0', display: 'flex' }}>{addButton}</div> : null}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '28px 20px 14px' }}>
          <h2 style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-.02em' }}>
            {status === 'open' ? (
              <>
                All topics <span className="t3" style={{ fontWeight: 600 }}>{topics.length}</span>
              </>
            ) : (
              'Topics'
            )}
          </h2>
          <div style={{ display: 'flex', gap: 8 }}>{status === 'open' ? chipsOpen : chipsSelecting}</div>
        </div>
        {status !== 'open' && people.length > 1 ? (
          <div className="chips scroll" aria-label="Filter by person">
            {personChips}
          </div>
        ) : null}
      </div>

      <div className="board">
        {/* ---------- Laptop heading ---------- */}
        <div className="only-wide">
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', flexWrap: 'wrap', gap: '16px 24px' }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <StatusPill status={status} />
                <span className="t2" style={{ fontSize: 14, fontWeight: 600 }}>
                  {showLine} · {status === 'open' ? `submissions close ${cutoff}` : `submissions closed ${cutoff}`}
                </span>
              </div>
              <h1 className="h1 xl">{status === 'open' ? `Closes ${cutoff}` : headline}</h1>
            </div>
            <div className="chips">
              {status === 'open' ? chipsOpen : chipsSelecting}
              {status !== 'open' ? personChips : null}
            </div>
          </div>
        </div>
        {/* ---------- Cards (both layouts) and the laptop side panel ---------- */}
        <div className="board-body">
          <div className="cards board-grid">
            {shown.length
              ? shown.map((t) => (
                  <TopicCard
                    key={t.id}
                    topic={t}
                    mode={status}
                    viewerMemberId={me.member_id}
                    isAdmin={me.is_admin}
                    full={full}
                    now={now}
                    tz={tz}
                    base={base}
                    actions={actions}
                    topRank={status === 'open' ? (topRank.get(t.id) ?? null) : null}
                    nameOf={nameOf}
                  />
                ))
              : empty}
          </div>
          <aside className="gl only-wide board-aside">
            {status === 'open' ? (
              <>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                  <h2 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>Top 5 so far</h2>
                  <span style={{ fontSize: 14, fontWeight: 700 }} className="t2">
                    by thumbs-ups
                  </span>
                </div>
                <Segments filled={top.length} />
                <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }} aria-label="Top 5 so far">
                  {Array.from({ length: MAX_PICKS }, (_, i) => {
                    const p = top[i];
                    return p ? (
                      <li key={i} className="slot" style={{ gridTemplateColumns: '32px minmax(0,1fr) auto' }}>
                        <span className="rk">{i + 1}</span>
                        <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <span style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.3 }}>{p.title}</span>
                          <span className="t3" style={{ fontSize: 13, fontWeight: 600 }}>
                            {p.member_name}
                          </span>
                        </span>
                        <span className="votes" aria-label={`${p.votes} ${p.votes === 1 ? 'thumbs-up' : 'thumbs-ups'}`}>
                          👍 {p.votes}
                        </span>
                      </li>
                    ) : (
                      <li key={i} className="slot open">
                        <span className="slot-n">{i + 1}</span>
                        <span className="t3" style={{ fontSize: 14, fontWeight: 600 }}>
                          Needs a thumbs-up
                        </span>
                      </li>
                    );
                  })}
                </ol>
                <p className="ds" style={{ fontSize: 14 }}>
                  When submissions close these become the five, in this order. Ties go to the one added first. You can still swap them after.
                </p>
                <p className="ds">{subline}</p>
                {isMember ? (
                  <span className="t2" style={{ fontSize: 14, fontWeight: 700 }}>
                    You&apos;ve added {mine.length} of {MAX_TOPICS_PER_PERSON} topics
                  </span>
                ) : null}
                {addButton}
              </>
            ) : (
              <>
                <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                  <h2 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>The five</h2>
                  <span style={{ fontSize: 14, fontWeight: 700 }} className="t2">
                    {picks.length} of {MAX_PICKS} selected
                  </span>
                </div>
                <Segments filled={picks.length} />
                <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {Array.from({ length: MAX_PICKS }, (_, i) => {
                    const p = picks[i];
                    return p ? (
                      <li key={i} className="slot">
                        <span className="rk">{i + 1}</span>
                        <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                          <span style={{ fontSize: 15, fontWeight: 700, lineHeight: 1.3 }}>{p.title}</span>
                          <span className="t3" style={{ fontSize: 13, fontWeight: 600 }}>
                            {p.member_name}
                          </span>
                        </span>
                      </li>
                    ) : (
                      <li key={i} className="slot open">
                        <span className="slot-n">{i + 1}</span>
                        <span className="t3" style={{ fontSize: 14, fontWeight: 600 }}>
                          Open slot
                        </span>
                      </li>
                    );
                  })}
                </ol>
                {status === 'archived' ? <p className="ds">{subline}</p> : null}
                <Link href={href(base, '/rundown')} className="btn bp bl bw">
                  Open rundown
                </Link>
              </>
            )}
          </aside>
        </div>
      </div>
    </>
  );
}

/** Card actions backed by the API; each reloads the board afterwards. */
export function useCardActions(reload: () => Promise<void>): CardActions {
  const { api } = useWwtb();
  const after = <T,>(p: Promise<T>) => p.then(() => reload());
  return {
    select: (t) => after(api.select(t.week_id, t.id)),
    deselect: (t) => after(api.deselect(t.week_id, t.id)),
    withdraw: (t) => after(api.withdrawTopic(t.id)),
    retry: (t) => after(api.retrySummary(t.id)),
    remove: (t, reason) => after(api.removeTopic(t.id, reason)),
    vote: (t, on) => after(api.vote(t.id, on)),
  };
}

export function Loading({ error, onRetry }: { error: string | null; onRetry?: () => void }) {
  return (
    <div className="narrow" style={{ padding: '32px 20px', display: 'flex', flexDirection: 'column', gap: 12 }}>
      {error ? (
        <>
          <div role="alert" className="nt err">
            {error}
          </div>
          {onRetry ? (
            <button type="button" className="btn bg" style={{ alignSelf: 'flex-start' }} onClick={onRetry}>
              Try again
            </button>
          ) : null}
        </>
      ) : (
        <p className="ds">Loading…</p>
      )}
    </div>
  );
}

export function BoardScreen() {
  const { api, me, base, signOut } = useWwtb();
  const [board, setBoard] = useCachedState<Board | null>(cacheKey(me, 'board'), null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<Filter>({ kind: 'all' });
  const load = useCallback(async () => {
    try {
      setBoard(await api.board());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [api, setBoard]);
  usePolling(load);
  const actions = useCardActions(load);
  useEffect(() => {
    // A topic was just added: this tab's unsent draft is no longer needed.
    if (window.location.search.includes('added=1')) {
      try {
        sessionStorage.removeItem('wwtb-topic-draft');
      } catch {
        // storage blocked
      }
    }
  }, []);
  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="board" wide onSignOut={signOut}>
      {board ? <BoardView board={board} base={base} filter={filter} onFilter={setFilter} actions={actions} /> : <Loading error={error} onRetry={load} />}
      {board && error ? (
        <div role="alert" className="nt err" style={{ margin: '0 16px 16px' }}>
          {error}
        </div>
      ) : null}
    </Shell>
  );
}

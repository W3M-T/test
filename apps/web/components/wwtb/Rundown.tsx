'use client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fmtCutoff, fmtDayTime, fmtShowDate } from '@/lib/wwtb/time';
import type { Board, PastWeek, PastWeekRow, Topic, Week } from '@/lib/wwtb/types';
import { MAX_PICKS, picksOf, rundownText, summaryView } from '@/lib/wwtb/util';
import { Avatar } from './bits';
import { Loading, usePolling } from './Board';
import { useCachedState } from '@/lib/wwtb/cache';
import { cacheKey, errorText, href, useWwtb } from './context';
import { ArrowLeft, ChevronDown, ChevronRight, ChevronUp, Copy } from './icons';
import { Shell } from './Shell';
import { TopicCard, TopicLink } from './TopicCard';

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);
  return (
    <button
      type="button"
      className="btn bp"
      style={{ flex: 1, padding: '0 12px' }}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          const ta = document.createElement('textarea');
          ta.value = text;
          document.body.appendChild(ta);
          ta.select();
          document.execCommand('copy');
          ta.remove();
        }
        setCopied(true);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => setCopied(false), 2000);
      }}
    >
      <Copy />
      <span aria-live="polite">{copied ? 'Copied' : 'Copy as text'}</span>
    </button>
  );
}

function MoveButtons({ first, last, onMove }: { first: boolean; last: boolean; onMove?: (d: 'up' | 'down') => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async (d: 'up' | 'down') => {
    if (!onMove) return;
    setBusy(true);
    setError(null);
    try {
      await onMove(d);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
      <div style={{ display: 'flex', gap: 8 }}>
        <button type="button" className="rb" disabled={first || busy} aria-label="Move up" onClick={() => go('up')}>
          <ChevronUp />
        </button>
        <button type="button" className="rb" disabled={last || busy} aria-label="Move down" onClick={() => go('down')}>
          <ChevronDown size={18} />
        </button>
      </div>
      {error ? (
        <p role="alert" className="err-inline">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** The five in order, in large type. Reorder buttons only while selecting is open. */
export function RundownView({
  week,
  picks,
  now,
  changeHref,
  onMove,
}: {
  week: Week;
  picks: Topic[];
  now: Date;
  changeHref?: string;
  onMove?: (t: Topic, d: 'up' | 'down') => Promise<void>;
}) {
  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: '28px 20px 0' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="eb">{fmtDayTime(new Date(week.show_at), week.tz)}</div>
          <h1 className="h1 xl">Rundown</h1>
          <p className="t2" style={{ fontSize: 14.5, fontWeight: 600 }}>
            {picks.length} of {MAX_PICKS} selected
          </p>
        </div>
        {picks.length ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <CopyButton text={rundownText(week, picks, now)} />
            {changeHref ? (
              <Link href={changeHref} className="btn bg" style={{ flex: 1, padding: '0 12px' }}>
                Change picks
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      <ol style={{ listStyle: 'none', margin: 0, padding: '20px 16px 32px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        {picks.map((t, i) => {
          const ready = summaryView(t, now) === 'ready';
          return (
            <li key={t.id} className="tc" style={{ display: 'grid', gridTemplateColumns: '34px minmax(0,1fr)', gap: '4px 14px' }}>
              <div className="num" aria-hidden="true">
                {t.position}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
                <h2 className="tt" style={{ fontSize: 22 }}>
                  <span className="sr">Number {t.position}: </span>
                  {t.title}
                </h2>
                <p style={{ fontSize: 15.5, lineHeight: 1.5, color: 'rgba(255,255,255,.88)', whiteSpace: 'pre-line' }}>{ready ? t.summary : t.description}</p>
                {!ready ? (
                  <span className="t3" style={{ fontSize: 13 }}>
                    {t.description ? 'AI summary unavailable; showing the context.' : 'AI summary unavailable.'}
                  </span>
                ) : null}
                <TopicLink link={t.link} />
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingTop: 12, borderTop: '1px solid rgba(255,255,255,.08)' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700 }}>
                    <Avatar name={t.member_name} hue={t.member_hue} size={28} />
                    {t.member_name}
                  </span>
                  {onMove ? <MoveButtons first={i === 0} last={i === picks.length - 1} onMove={(d) => onMove(t, d)} /> : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

export function RundownEmpty({ board, base }: { board: Board; base: string }) {
  const { week } = board;
  const tz = week.tz;
  return (
    <div className="tc empty" style={{ margin: '0 16px 32px' }}>
      <b>No picks yet</b>
      <span className="ds">
        {week.status === 'open'
          ? `Selecting opens when submissions close, ${fmtCutoff(new Date(week.locks_at), tz)}. The show is ${fmtDayTime(new Date(week.show_at), tz)}.`
          : week.status === 'locked'
            ? 'Pick up to five topics on the board. They show up here in order.'
            : 'Nothing was picked for this show.'}
      </span>
      {week.status === 'locked' ? (
        <Link href={href(base, '/board')} className="btn bp sm" style={{ marginTop: 8 }}>
          Go to the board
        </Link>
      ) : null}
    </div>
  );
}

export function RundownScreen() {
  const { api, me, base, signOut } = useWwtb();
  const [board, setBoard] = useCachedState<Board | null>(cacheKey(me, 'board'), null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setBoard(await api.board());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [api, setBoard]);
  usePolling(load);
  const picks = board ? picksOf(board.topics) : [];
  const locked = board?.week.status === 'locked' && me.memberId !== null;
  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="rundown" onSignOut={signOut}>
      {board ? (
        <div className="narrow" style={{ maxWidth: 760 }}>
          <RundownView
            week={board.week}
            picks={picks}
            now={new Date(board.now)}
            changeHref={locked ? href(base, '/board') : undefined}
            onMove={locked ? async (t, d) => { await api.move(t.week_id, t.id, d); await load(); } : undefined}
          />
          {picks.length === 0 ? <RundownEmpty board={board} base={base} /> : null}
        </div>
      ) : (
        <Loading error={error} onRetry={load} />
      )}
    </Shell>
  );
}

export function PastListView({ weeks, base }: { weeks: PastWeekRow[]; base: string }) {
  return (
    <div className="narrow" style={{ maxWidth: 760 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '28px 20px 18px' }}>
        <h1 className="h1 xl">Past weeks</h1>
        <p className="ds">Read-only. Each week keeps its topics and its rundown.</p>
      </div>
      {weeks.length ? (
        <ul style={{ listStyle: 'none', margin: 0, padding: '0 16px 32px', display: 'flex', flexDirection: 'column', gap: 12 }}>
          {weeks.map((w) => (
            <li key={w.show_date}>
              <Link
                href={href(base, `/past/${w.show_date}`)}
                className="tc"
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 76, padding: '14px 20px', borderRadius: 24 }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-.02em' }}>{fmtShowDate(w.show_date)}</span>
                  <span className="t3" style={{ fontSize: 13.5, fontWeight: 600 }}>
                    {w.topic_count} {w.topic_count === 1 ? 'topic' : 'topics'} · {w.pick_count} selected
                    {w.closed_at ? ' · closed early' : ''}
                  </span>
                </div>
                <span className="t2" style={{ display: 'inline-flex' }}>
                  <ChevronRight />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="tc empty" style={{ margin: '0 16px 32px' }}>
          <b>No past weeks yet</b>
          <span className="ds">After a show, its board and rundown are kept here.</span>
        </div>
      )}
    </div>
  );
}

export function PastScreen() {
  const { api, me, base, signOut } = useWwtb();
  const [weeks, setWeeks] = useCachedState<PastWeekRow[] | null>(cacheKey(me, 'past'), null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setWeeks(await api.pastWeeks());
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [api, setWeeks]);
  useEffect(() => {
    // Loading data from the API once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="past" onSignOut={signOut}>
      {weeks ? <PastListView weeks={weeks} base={base} /> : <Loading error={error} onRetry={load} />}
    </Shell>
  );
}

export function PastWeekView({ data, base }: { data: PastWeek; base: string }) {
  const now = new Date(data.now);
  const picks = picksOf(data.topics);
  return (
    <div className="narrow" style={{ maxWidth: 760 }}>
      <div style={{ padding: '8px 16px 0' }}>
        <Link href={href(base, '/past')} className="btn" style={{ height: 44, padding: '0 8px', gap: 6, color: 'rgba(255,255,255,.76)' }}>
          <ArrowLeft />
          Past weeks
        </Link>
      </div>
      <RundownView week={data.week} picks={picks} now={now} />
      {picks.length === 0 ? (
        <div className="tc empty" style={{ margin: '0 16px 20px' }}>
          <b>No picks</b>
          <span className="ds">Nothing was selected for this show.</span>
        </div>
      ) : null}
      <h2 style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-.02em', padding: '8px 20px 14px' }}>
        All topics <span className="t3" style={{ fontWeight: 600 }}>{data.topics.length}</span>
      </h2>
      <div className="cards" style={{ padding: '0 16px 32px' }}>
        {data.topics.map((t) => (
          <TopicCard key={t.id} topic={t} mode="archived" viewerMemberId={null} isAdmin={false} full now={now} tz={data.week.tz} base={base} />
        ))}
        {data.topics.length === 0 ? (
          <div className="tc empty">
            <b>No topics</b>
            <span className="ds">Nothing was submitted this week.</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function PastWeekScreen({ showDate }: { showDate: string }) {
  const { api, me, base, signOut } = useWwtb();
  const [data, setData] = useCachedState<PastWeek | null | undefined>(cacheKey(me, `week:${showDate}`), undefined);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(/^\d{4}-\d{2}-\d{2}$/.test(showDate) ? await api.pastWeek(showDate) : null);
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, [api, showDate, setData]);
  useEffect(() => {
    // Loading data from the API once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);
  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active="past" onSignOut={signOut}>
      {data ? (
        <PastWeekView data={data} base={base} />
      ) : data === null ? (
        <div className="narrow" style={{ padding: '40px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h1 className="h1">No such week</h1>
          <p className="ds">There’s no archived week for that date.</p>
          <Link href={href(base, '/past')} className="btn bp" style={{ alignSelf: 'flex-start' }}>
            Past weeks
          </Link>
        </div>
      ) : (
        <Loading error={error} onRetry={load} />
      )}
    </Shell>
  );
}

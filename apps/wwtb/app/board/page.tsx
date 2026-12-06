import Link from 'next/link';
import { Shell, SignInScreen } from '@/components/shell';
import { Avatar, Segments, StatusPill } from '@/components/bits';
import { Plus } from '@/components/icons';
import { AutoRefresh } from '@/components/client';
import { ClearDraft } from '@/components/forms';
import { TopicCard, type CardMode } from '@/components/topic-card';
import { currentMember } from '@/lib/server';
import { getDb } from '@/lib/db/index.ts';
import { now as clockNow } from '@/lib/clock.ts';
import { boardTz, MAX_PICKS, MAX_TOPICS_PER_PERSON } from '@/lib/config.ts';
import { getCurrentWeek, weekStatus } from '@/lib/weeks.ts';
import { listTopics, type TopicRow } from '@/lib/topics.ts';
import { fmtCutoff, fmtDayTime, fmtTimeLeft } from '@/lib/time.ts';

type Filter = { kind: 'all' } | { kind: 'mine' } | { kind: 'sel' } | { kind: 'person'; id: number };

function parseFilter(sp: Record<string, string | string[] | undefined>): Filter {
  const f = typeof sp.f === 'string' ? sp.f : '';
  if (f === 'mine') return { kind: 'mine' };
  if (f === 'sel') return { kind: 'sel' };
  const p = Number(typeof sp.p === 'string' ? sp.p : '');
  if (Number.isInteger(p) && p > 0) return { kind: 'person', id: p };
  return { kind: 'all' };
}

function Chip({ href, on, children }: { href: string; on: boolean; children: React.ReactNode }) {
  return (
    <Link href={href} className={`chip${on ? ' on' : ''}`} aria-current={on ? 'true' : undefined} scroll={false}>
      {children}
    </Link>
  );
}

export default async function BoardPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const member = await currentMember();
  if (!member) return <SignInScreen />;
  const sp = await searchParams;
  const db = await getDb();
  const now = clockNow();
  const tz = boardTz();
  const week = await getCurrentWeek(db, now, tz);
  const status = weekStatus(week, now);
  const mode: CardMode = status;
  const topics = await listTopics(db, week.id);
  const isAdmin = member.role === 'admin';

  const mine = topics.filter((t) => t.member_id === member.id);
  const picks = topics.filter((t) => t.position !== null).sort((a, b) => a.position! - b.position!);
  const full = picks.length >= MAX_PICKS;
  const filter = parseFilter(sp);
  const shown = topics.filter((t: TopicRow) => {
    if (filter.kind === 'mine') return t.member_id === member.id;
    if (filter.kind === 'sel') return t.position !== null;
    if (filter.kind === 'person') return t.member_id === filter.id;
    return true;
  });
  // People with topics this week, for the per-person filter.
  const people = [...new Map(topics.map((t) => [t.member_id, { id: t.member_id, name: t.member_name, hue: t.member_hue }])).values()];

  const showLine = `Show ${fmtDayTime(week.show_at, tz)}`;
  const cutoff = fmtCutoff(week.locks_at, tz);
  const [cutDay, ...cutRest] = cutoff.split(' ');
  const canAdd = status === 'open' && mine.length < MAX_TOPICS_PER_PERSON;
  const nextBoard = fmtDayTime(week.rollover_at, tz);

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
      ? fmtTimeLeft(week.locks_at.getTime() - now.getTime())
      : status === 'locked'
        ? `Submissions closed ${cutoff}.`
        : `The board is read-only. A new board opens ${nextBoard}.`;

  const addButton = canAdd ? (
    <Link href="/board/new" className="btn bp bl bw">
      <Plus />
      Add a topic
    </Link>
  ) : status === 'open' ? (
    <button type="button" className="btn bp bl bw" disabled>
      You&apos;ve added {MAX_TOPICS_PER_PERSON} topics
    </button>
  ) : null;

  const chipsOpen = (
    <>
      <Chip href="/board" on={filter.kind === 'all'}>
        All
      </Chip>
      <Chip href="/board?f=mine" on={filter.kind === 'mine'}>
        Mine
      </Chip>
    </>
  );
  const chipsSelecting = (
    <>
      <Chip href="/board" on={filter.kind === 'all'}>
        All {topics.length}
      </Chip>
      <Chip href="/board?f=sel" on={filter.kind === 'sel'}>
        Selected {picks.length}
      </Chip>
    </>
  );
  const personChips = people.map((p) => (
    <Chip key={p.id} href={`/board?p=${p.id}`} on={filter.kind === 'person' && filter.id === p.id}>
      <Avatar name={p.name} hue={p.hue} size={24} />
      {p.name}
    </Chip>
  ));

  const empty = (
    <div className="tc empty">
      {topics.length === 0 ? (
        <>
          <b>No topics yet</b>
          <span className="ds">
            {status === 'open' ? `Be the first. Topics can be added until ${cutoff}.` : 'Nothing was submitted this week.'}
          </span>
        </>
      ) : (
        <>
          <b>Nothing matches this filter</b>
          <Link href="/board" className="lk">
            Show all topics
          </Link>
        </>
      )}
    </div>
  );

  const cards = shown.map((t) => (
    <TopicCard key={t.id} topic={t} mode={mode} viewerId={member.id} isAdmin={isAdmin} full={full} now={now} tz={tz} />
  ));

  return (
    <Shell member={member} active="board" wide>
      <AutoRefresh />
      {sp.added ? <ClearDraft /> : null}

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
            <Segments filled={status === 'open' ? mine.length : picks.length} />
            <div style={{ fontSize: 14, fontWeight: 700 }}>
              {status === 'open' ? `You've added ${mine.length} of ${MAX_TOPICS_PER_PERSON} topics` : `${picks.length} of ${MAX_PICKS} selected`}
            </div>
          </div>
          {status !== 'open' ? (
            <Link href="/rundown" className="btn bg bw">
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

      {/* ---------- Laptop heading ---------- */}
      <div className="board">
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
            <div className="cards board-grid">{shown.length ? cards : empty}</div>
            <aside className="gl only-wide board-aside">
              {status === 'open' ? (
                <>
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
                    <h2 style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>Your topics</h2>
                    <span style={{ fontSize: 14, fontWeight: 700 }} className="t2">
                      {mine.length} of {MAX_TOPICS_PER_PERSON}
                    </span>
                  </div>
                  <Segments filled={mine.length} />
                  <p className="ds">{subline}</p>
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
                          <span
                            style={{
                              display: 'grid',
                              placeItems: 'center',
                              width: 28,
                              height: 28,
                              borderRadius: '50%',
                              border: '1px dashed rgba(255,255,255,.35)',
                              fontSize: 13,
                              fontWeight: 800,
                              color: 'rgba(255,255,255,.58)',
                            }}
                          >
                            {i + 1}
                          </span>
                          <span className="t3" style={{ fontSize: 14, fontWeight: 600 }}>
                            Open slot
                          </span>
                        </li>
                      );
                    })}
                  </ol>
                  {status === 'archived' ? <p className="ds">{subline}</p> : null}
                  <Link href="/rundown" className="btn bp bl bw">
                    Open rundown
                  </Link>
                </>
              )}
            </aside>
        </div>
      </div>
    </Shell>
  );
}

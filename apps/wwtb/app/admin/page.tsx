import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell, SignInScreen } from '@/components/shell';
import { StatusPill } from '@/components/bits';
import { AdminRoster, WeekControls, type RosterMember } from '@/components/admin';
import { ActivityTable } from '@/components/activity';
import { currentMember } from '@/lib/server';
import { getDb } from '@/lib/db/index.ts';
import { now as clockNow } from '@/lib/clock.ts';
import { boardTz } from '@/lib/config.ts';
import { listMembers } from '@/lib/members.ts';
import { listEvents } from '@/lib/audit.ts';
import { getCurrentWeek, weekStatus } from '@/lib/weeks.ts';
import { fmtCutoff, fmtDayTime, localParts, toLocalDateTimeInput } from '@/lib/time.ts';

export default async function AdminPage() {
  const member = await currentMember();
  if (!member) return <SignInScreen />;
  if (member.role !== 'admin') notFound();
  const db = await getDb();
  const now = clockNow();
  const tz = boardTz();
  const [members, events, week] = await Promise.all([listMembers(db), listEvents(db, 8), getCurrentWeek(db, now, tz)]);
  const status = weekStatus(week, now);
  const dayFmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, month: 'short', day: 'numeric' });
  // Only what the roster needs: never the code hash.
  const roster: RosterMember[] = members.map((m) => ({
    id: m.id,
    name: m.display_name,
    email: m.email,
    role: m.role,
    note: m.note,
    hue: m.hue,
    active: m.active,
    hasCode: m.has_code,
    codeIssuedLabel: m.code_issued_at ? dayFmt.format(m.code_issued_at) : null,
    isMe: m.id === member.id,
  }));
  const show = localParts(week.show_at, tz);
  const untilDefault = toLocalDateTimeInput(new Date(Math.max(now.getTime() + 24 * 3600_000, week.locks_at.getTime())), tz);
  return (
    <Shell member={member} active="admin" wide>
      <div className="wrap" style={{ padding: '36px 32px 56px', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="eb">Team access</span>
          <h1 className="h1 xl">Admin</h1>
        </div>
        <AdminRoster members={roster} />
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-start', gap: 24 }}>
          <section className="gl" style={{ flex: '1 1 440px', minWidth: 0, padding: 22, display: 'flex', flexDirection: 'column', gap: 18 }} aria-labelledby="week-h">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
              <h2 id="week-h" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>
                This week
              </h2>
              <StatusPill status={status} />
            </div>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '10px 20px', fontSize: 14.5 }}>
              <dt className="t3" style={{ fontWeight: 600 }}>
                {status === 'open' ? 'Locks at' : 'Locked at'}
              </dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>
                {fmtDayTime(new Date(week.locks_at.getTime() - 60_000), tz)}
                <span className="t3" style={{ fontWeight: 500 }}> (last minute: {fmtCutoff(week.locks_at, tz)})</span>
              </dd>
              <dt className="t3" style={{ fontWeight: 600 }}>
                Show
              </dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>{fmtDayTime(week.show_at, tz)}</dd>
              <dt className="t3" style={{ fontWeight: 600 }}>
                Next board opens
              </dt>
              <dd style={{ margin: 0, fontWeight: 700 }}>{fmtDayTime(week.rollover_at, tz)}</dd>
            </dl>
            <WeekControls
              weekId={week.id}
              archived={status === 'archived'}
              showDate={week.show_date}
              showTime={`${String(show.hour).padStart(2, '0')}:${String(show.minute).padStart(2, '0')}`}
              untilDefault={untilDefault}
            />
            <p className="t3" style={{ fontSize: 13 }}>
              To remove a topic, use Remove on its card on the Board.
            </p>
          </section>
          <section className="gl" style={{ flex: '1 1 480px', minWidth: 0, overflow: 'hidden' }} aria-labelledby="activity-h">
            <div style={{ padding: '22px 22px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <h2 id="activity-h" style={{ fontSize: 22, fontWeight: 800, letterSpacing: '-.02em' }}>
                Activity
              </h2>
              <Link href="/admin/activity" className="btn bq sm">
                View all
              </Link>
            </div>
            <ActivityTable events={events} tz={tz} now={now} />
          </section>
        </div>
      </div>
    </Shell>
  );
}

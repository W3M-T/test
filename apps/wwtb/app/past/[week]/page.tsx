import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell, SignInScreen } from '@/components/shell';
import { ArrowLeft } from '@/components/icons';
import { Rundown } from '@/components/rundown';
import { TopicCard } from '@/components/topic-card';
import { currentMember } from '@/lib/server';
import { getDb } from '@/lib/db/index.ts';
import { now as clockNow } from '@/lib/clock.ts';
import { getWeekByShowDate, weekStatus } from '@/lib/weeks.ts';
import { listTopics } from '@/lib/topics.ts';
import { parseYmd } from '@/lib/time.ts';

export default async function PastWeekPage({ params }: { params: Promise<{ week: string }> }) {
  const member = await currentMember();
  if (!member) return <SignInScreen />;
  const { week: key } = await params;
  if (!parseYmd(key)) notFound();
  const db = await getDb();
  const now = clockNow();
  const week = await getWeekByShowDate(db, key);
  if (!week || weekStatus(week, now) !== 'archived') notFound();
  const topics = await listTopics(db, week.id);
  const picks = topics.filter((t) => t.position !== null).sort((a, b) => a.position! - b.position!);
  return (
    <Shell member={member} active="past">
      <div className="narrow" style={{ maxWidth: 760 }}>
        <div style={{ padding: '8px 16px 0' }}>
          <Link href="/past" className="btn" style={{ height: 44, padding: '0 8px', gap: 6, color: 'rgba(255,255,255,.76)' }}>
            <ArrowLeft />
            Past weeks
          </Link>
        </div>
        <Rundown week={week} picks={picks} editable={false} now={now} />
        {picks.length === 0 ? (
          <div className="tc empty" style={{ margin: '0 16px 20px' }}>
            <b>No picks</b>
            <span className="ds">Nothing was selected for this show.</span>
          </div>
        ) : null}
        <h2 style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-.02em', padding: '8px 20px 14px' }}>
          All topics <span className="t3" style={{ fontWeight: 600 }}>{topics.length}</span>
        </h2>
        <div className="cards" style={{ padding: '0 16px 32px' }}>
          {topics.map((t) => (
            <TopicCard key={t.id} topic={t} mode="archived" viewerId={member.id} isAdmin={false} full now={now} tz={week.board_tz} />
          ))}
          {topics.length === 0 ? (
            <div className="tc empty">
              <b>No topics</b>
              <span className="ds">Nothing was submitted this week.</span>
            </div>
          ) : null}
        </div>
      </div>
    </Shell>
  );
}

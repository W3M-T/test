import Link from 'next/link';
import { Shell, SignInScreen } from '@/components/shell';
import { ArrowLeft } from '@/components/icons';
import { TopicForm } from '@/components/forms';
import { currentMember } from '@/lib/server';
import { getDb } from '@/lib/db/index.ts';
import { now as clockNow } from '@/lib/clock.ts';
import { boardTz, MAX_TOPICS_PER_PERSON } from '@/lib/config.ts';
import { getCurrentWeek, weekStatus } from '@/lib/weeks.ts';
import { countMemberTopics } from '@/lib/topics.ts';
import { fmtCutoff } from '@/lib/time.ts';

export default async function NewTopicPage() {
  const member = await currentMember();
  if (!member) return <SignInScreen />;
  const db = await getDb();
  const now = clockNow();
  const tz = boardTz();
  const week = await getCurrentWeek(db, now, tz);
  const status = weekStatus(week, now);
  const used = await countMemberTopics(db, week.id, member.id);
  const cutoff = fmtCutoff(week.locks_at, tz);
  return (
    <Shell member={member} active="board">
      <div className="narrow" style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: '8px 16px 32px' }}>
        <Link href="/board" className="btn" style={{ alignSelf: 'flex-start', height: 44, padding: '0 8px', gap: 6, color: 'rgba(255,255,255,.76)' }}>
          <ArrowLeft />
          Board
        </Link>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 4px' }}>
          <h1 className="h1">Add a topic</h1>
          <p className="ds">
            {status === 'open' ? `Closes ${cutoff} · ${used} of ${MAX_TOPICS_PER_PERSON} used` : `Submissions closed ${cutoff}.`}
          </p>
        </div>
        {status !== 'open' ? (
          <div className="nt" role="status">
            Submissions are closed for this week. You can still type here; the server will tell you if it cannot be added.
          </div>
        ) : used >= MAX_TOPICS_PER_PERSON ? (
          <div className="nt" role="status">
            You&apos;ve added {MAX_TOPICS_PER_PERSON} topics this week. Withdraw one to add another.
          </div>
        ) : null}
        <TopicForm mode="new" weekId={week.id} cutoffText={cutoff} />
      </div>
    </Shell>
  );
}

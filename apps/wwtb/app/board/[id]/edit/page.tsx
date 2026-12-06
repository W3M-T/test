import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell, SignInScreen } from '@/components/shell';
import { ArrowLeft } from '@/components/icons';
import { TopicForm } from '@/components/forms';
import { currentMember } from '@/lib/server';
import { getDb } from '@/lib/db/index.ts';
import { now as clockNow } from '@/lib/clock.ts';
import { boardTz } from '@/lib/config.ts';
import { getWeekById, weekStatus } from '@/lib/weeks.ts';
import { getTopic } from '@/lib/topics.ts';
import { fmtCutoff } from '@/lib/time.ts';

export default async function EditTopicPage({ params }: { params: Promise<{ id: string }> }) {
  const member = await currentMember();
  if (!member) return <SignInScreen />;
  const { id } = await params;
  const topicId = Number(id);
  if (!Number.isInteger(topicId) || topicId <= 0) notFound();
  const db = await getDb();
  const topic = await getTopic(db, topicId);
  if (!topic || topic.member_id !== member.id) notFound();
  const week = (await getWeekById(db, topic.week_id))!;
  const now = clockNow();
  const tz = boardTz();
  const open = weekStatus(week, now) === 'open';
  const cutoff = fmtCutoff(week.locks_at, tz);
  return (
    <Shell member={member} active="board">
      <div className="narrow" style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: '8px 16px 32px' }}>
        <Link href="/board" className="btn" style={{ alignSelf: 'flex-start', height: 44, padding: '0 8px', gap: 6, color: 'rgba(255,255,255,.76)' }}>
          <ArrowLeft />
          Board
        </Link>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 4px' }}>
          <h1 className="h1">Edit topic</h1>
          <p className="ds">{open ? `Closes ${cutoff}` : `Submissions closed ${cutoff}.`}</p>
        </div>
        {!open ? (
          <div className="nt" role="status">
            Submissions are closed, so this topic can no longer be edited.
          </div>
        ) : null}
        <TopicForm
          mode="edit"
          topicId={topic.id}
          initial={{ title: topic.title, description: topic.description, link: topic.link ?? '' }}
          cutoffText={cutoff}
        />
      </div>
    </Shell>
  );
}

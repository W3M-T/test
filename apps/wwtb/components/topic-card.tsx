import Link from 'next/link';
import type { TopicRow } from '@/lib/topics';
import { MAX_SUMMARY_RUNS } from '@/lib/config';
import { summaryView } from '@/lib/summary/run';
import { fmtWeekdayTime } from '@/lib/time';
import { siteName } from '@/lib/validate';
import { Avatar } from './bits';
import { External, Wave } from './icons';
import { RemoveTopic, RetryButton, SelectButton, WithdrawButton } from './client';

export type CardMode = 'open' | 'locked' | 'archived';

export function TopicLink({ href }: { href: string }) {
  return (
    <a className="lk" href={href} target="_blank" rel="noopener noreferrer nofollow">
      {siteName(href)} <External />
    </a>
  );
}

export function SummaryBox({ topic, now, allowRetry }: { topic: TopicRow; now: Date; allowRetry: boolean }) {
  const view = summaryView(topic, now);
  const note =
    view === 'pending' ? 'Summarizing…' : view === 'ready' && topic.summary_note === 'description_only' && topic.link ? 'from description only' : null;
  return (
    <div className="ai" style={view === 'unavailable' ? { gap: 10 } : undefined}>
      <div className="top">
        <span className="lb">
          <Wave />
          AI summary
        </span>
        {note ? <span className="nb">{note}</span> : null}
      </div>
      {view === 'pending' ? (
        <>
          <div className="sk" />
          <div className="sk" style={{ width: '70%' }} />
        </>
      ) : view === 'ready' ? (
        <p>{topic.summary}</p>
      ) : (
        <>
          <p>Summary unavailable.</p>
          {allowRetry && topic.summary_runs < MAX_SUMMARY_RUNS ? <RetryButton topicId={topic.id} /> : null}
        </>
      )}
    </div>
  );
}

export function TopicCard({
  topic,
  mode,
  viewerId,
  isAdmin,
  full,
  now,
  tz,
  wide,
}: {
  topic: TopicRow;
  mode: CardMode;
  viewerId: number;
  isAdmin: boolean;
  full: boolean;
  now: Date;
  tz: string;
  wide?: boolean;
}) {
  const own = topic.member_id === viewerId;
  const selected = topic.position !== null;
  const Title = wide ? 'h2' : 'h3';
  return (
    <article className={`tc${selected && mode !== 'open' ? ' sel' : ''}`} data-topic-id={topic.id}>
      <div className="au">
        <Avatar name={topic.member_name} hue={topic.member_hue} size={40} />
        <div className="who">
          <div className="nm">{topic.member_name}</div>
          <div className="mt">
            <time dateTime={new Date(topic.created_at).toISOString()}>{fmtWeekdayTime(topic.created_at, tz)}</time>
            {topic.edited_at ? (
              <span className="ed">
                {' · edited '}
                <time dateTime={new Date(topic.edited_at).toISOString()}>{fmtWeekdayTime(topic.edited_at, tz)}</time>
              </span>
            ) : null}
          </div>
        </div>
        {selected && mode !== 'open' ? (
          <span className="rk" aria-label={`Pick number ${topic.position}`}>
            {topic.position}
          </span>
        ) : null}
      </div>
      <Title className="tt">{topic.title}</Title>
      <p className="ds" style={{ whiteSpace: 'pre-line' }}>
        {topic.description}
      </p>
      {topic.link ? <TopicLink href={topic.link} /> : null}
      <SummaryBox topic={topic} now={now} allowRetry={mode !== 'archived'} />
      {mode === 'open' && own ? (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', paddingTop: 12, borderTop: '1px solid rgba(255,255,255,.08)' }}>
          <Link href={`/board/${topic.id}/edit`} className="btn bg sm">
            Edit
          </Link>
          <WithdrawButton topicId={topic.id} />
        </div>
      ) : null}
      {mode === 'locked' ? <SelectButton weekId={topic.week_id} topicId={topic.id} position={topic.position} full={full} /> : null}
      {isAdmin && mode !== 'archived' && !(mode === 'open' && own) ? (
        <div style={{ display: 'flex', paddingTop: mode === 'open' ? 12 : 0, borderTop: mode === 'open' ? '1px solid rgba(255,255,255,.08)' : undefined }}>
          <RemoveTopic topicId={topic.id} title={topic.title} />
        </div>
      ) : null}
    </article>
  );
}

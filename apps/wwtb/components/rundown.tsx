import Link from 'next/link';
import type { TopicRow } from '@/lib/topics';
import type { Week } from '@/lib/weeks';
import { MAX_PICKS } from '@/lib/config';
import { summaryView } from '@/lib/summary/run';
import { fmtDayTime } from '@/lib/time';
import { Avatar } from './bits';
import { CopyButton, MoveButtons } from './client';
import { TopicLink } from './topic-card';

export function rundownText(week: Week, picks: TopicRow[], now: Date): string {
  const lines = [`WWTB rundown · ${fmtDayTime(week.show_at, week.board_tz)}`, `${picks.length} of ${MAX_PICKS} selected`, ''];
  for (const t of picks) {
    lines.push(`${t.position}. ${t.title}`);
    lines.push(`   Submitted by ${t.member_name}`);
    const summary = summaryView(t, now) === 'ready' ? t.summary : null;
    lines.push(`   ${summary ? `AI summary: ${summary}` : t.description.replace(/\s+/g, ' ')}`);
    if (t.link) lines.push(`   ${t.link}`);
    lines.push('');
  }
  return lines.join('\n').trimEnd() + '\n';
}

/** The five in order, in large type. Reorder buttons only while selecting is open. */
export function Rundown({
  week,
  picks,
  editable,
  now,
  changeHref,
  title = 'Rundown',
}: {
  week: Week;
  picks: TopicRow[];
  editable: boolean;
  now: Date;
  changeHref?: string;
  title?: string;
}) {
  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18, padding: '28px 20px 0' }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="eb">{fmtDayTime(week.show_at, week.board_tz)}</div>
          <h1 className="h1 xl">{title}</h1>
          <p className="t2" style={{ fontSize: 14.5, fontWeight: 600 }}>
            {picks.length} of {MAX_PICKS} selected
          </p>
        </div>
        {picks.length ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <CopyButton text={rundownText(week, picks, now)} label="Copy as text" className="btn bp" style={{ flex: 1, padding: '0 12px' }} />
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
                <p style={{ fontSize: 15.5, lineHeight: 1.5, color: 'rgba(255,255,255,.88)', whiteSpace: 'pre-line' }}>
                  {ready ? t.summary : t.description}
                </p>
                {!ready ? (
                  <span className="t3" style={{ fontSize: 13 }}>
                    AI summary unavailable; showing the description.
                  </span>
                ) : null}
                {t.link ? <TopicLink href={t.link} /> : null}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    paddingTop: 12,
                    borderTop: '1px solid rgba(255,255,255,.08)',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 700 }}>
                    <Avatar name={t.member_name} hue={t.member_hue} size={28} />
                    {t.member_name}
                  </span>
                  {editable ? <MoveButtons weekId={week.id} topicId={t.id} first={i === 0} last={i === picks.length - 1} /> : null}
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

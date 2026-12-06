import Link from 'next/link';
import { Shell, SignInScreen } from '@/components/shell';
import { ChevronRight } from '@/components/icons';
import { currentMember } from '@/lib/server';
import { getDb } from '@/lib/db/index.ts';
import { now as clockNow } from '@/lib/clock.ts';
import { listPastWeeks } from '@/lib/weeks.ts';
import { fmtShowDate } from '@/lib/time.ts';

export default async function PastPage() {
  const member = await currentMember();
  if (!member) return <SignInScreen />;
  const weeks = await listPastWeeks(await getDb(), clockNow());
  return (
    <Shell member={member} active="past">
      <div className="narrow" style={{ maxWidth: 760 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '28px 20px 18px' }}>
          <h1 className="h1 xl">Past weeks</h1>
          <p className="ds">Read-only. Each week keeps its topics and its rundown.</p>
        </div>
        {weeks.length ? (
          <ul style={{ listStyle: 'none', margin: 0, padding: '0 16px 32px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            {weeks.map((w) => (
              <li key={w.id}>
                <Link
                  href={`/past/${w.show_date}`}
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
    </Shell>
  );
}

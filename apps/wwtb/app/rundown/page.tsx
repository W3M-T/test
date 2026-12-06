import Link from 'next/link';
import { Shell, SignInScreen } from '@/components/shell';
import { AutoRefresh } from '@/components/client';
import { Rundown } from '@/components/rundown';
import { currentMember } from '@/lib/server';
import { getDb } from '@/lib/db/index.ts';
import { now as clockNow } from '@/lib/clock.ts';
import { boardTz } from '@/lib/config.ts';
import { getCurrentWeek, weekStatus } from '@/lib/weeks.ts';
import { listTopics } from '@/lib/topics.ts';
import { fmtCutoff, fmtDayTime } from '@/lib/time.ts';

export default async function RundownPage() {
  const member = await currentMember();
  if (!member) return <SignInScreen />;
  const db = await getDb();
  const now = clockNow();
  const tz = boardTz();
  const week = await getCurrentWeek(db, now, tz);
  const status = weekStatus(week, now);
  const picks = (await listTopics(db, week.id)).filter((t) => t.position !== null).sort((a, b) => a.position! - b.position!);
  return (
    <Shell member={member} active="rundown">
      <AutoRefresh />
      <div className="narrow" style={{ maxWidth: 760 }}>
        <Rundown week={week} picks={picks} editable={status === 'locked'} now={now} changeHref={status === 'locked' ? '/board' : undefined} />
        {picks.length === 0 ? (
          <div className="tc empty" style={{ margin: '0 16px 32px' }}>
            <b>No picks yet</b>
            <span className="ds">
              {status === 'open'
                ? `Selecting opens when submissions close, ${fmtCutoff(week.locks_at, tz)}. The show is ${fmtDayTime(week.show_at, tz)}.`
                : status === 'locked'
                  ? 'Pick up to five topics on the board. They show up here in order.'
                  : 'Nothing was picked for this show.'}
            </span>
            {status === 'locked' ? (
              <Link href="/board" className="btn bp sm" style={{ marginTop: 8 }}>
                Go to the board
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
    </Shell>
  );
}

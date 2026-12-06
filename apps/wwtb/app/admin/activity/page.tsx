import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Shell, SignInScreen } from '@/components/shell';
import { ArrowLeft } from '@/components/icons';
import { ActivityTable } from '@/components/activity';
import { currentMember } from '@/lib/server';
import { getDb } from '@/lib/db/index.ts';
import { now as clockNow } from '@/lib/clock.ts';
import { boardTz } from '@/lib/config.ts';
import { countEvents, listEvents } from '@/lib/audit.ts';

const PAGE = 50;

export default async function ActivityPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const member = await currentMember();
  if (!member) return <SignInScreen />;
  if (member.role !== 'admin') notFound();
  const sp = await searchParams;
  const page = Math.max(1, Math.floor(Number(typeof sp.page === 'string' ? sp.page : '1')) || 1);
  const db = await getDb();
  const [events, total] = await Promise.all([listEvents(db, PAGE, (page - 1) * PAGE), countEvents(db)]);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  return (
    <Shell member={member} active="admin" wide>
      <div className="wrap" style={{ padding: '24px 32px 56px', display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 960 }}>
        <Link href="/admin" className="btn" style={{ alignSelf: 'flex-start', height: 44, padding: '0 8px', gap: 6, color: 'rgba(255,255,255,.76)' }}>
          <ArrowLeft />
          Admin
        </Link>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <span className="eb">Audit log</span>
          <h1 className="h1 xl">Activity</h1>
          <p className="ds">Every topic added, edited, withdrawn or removed, every select, deselect and reorder, and every roster, code and week change.</p>
        </div>
        <section className="gl" style={{ overflow: 'hidden' }}>
          <ActivityTable events={events} tz={boardTz()} now={clockNow()} full />
          <div className="pager">
            <span className="t3" style={{ fontSize: 13.5 }}>
              Page {page} of {pages} · {total} events
            </span>
            <div style={{ display: 'flex', gap: 8 }}>
              {page > 1 ? (
                <Link href={`/admin/activity?page=${page - 1}`} className="btn bg sm">
                  Newer
                </Link>
              ) : null}
              {page < pages ? (
                <Link href={`/admin/activity?page=${page + 1}`} className="btn bg sm">
                  Older
                </Link>
              ) : null}
            </div>
          </div>
        </section>
      </div>
    </Shell>
  );
}

import type { EventRow } from '@/lib/audit';
import { fmtDay, fmtWeekdayTime } from '@/lib/time';

export function ActivityTable({ events, tz, now, full }: { events: EventRow[]; tz: string; now: Date; full?: boolean }) {
  const weekAgo = now.getTime() - 6 * 86_400_000;
  return (
    <div style={{ overflowX: 'auto' }}>
      <table className="tb">
        <thead>
          <tr>
            <th>When</th>
            <th>Who</th>
            <th>What</th>
          </tr>
        </thead>
        <tbody>
          {events.map((e) => {
            const at = new Date(e.at);
            const when = full || at.getTime() < weekAgo ? `${fmtDay(at, tz)} ${fmtWeekdayTime(at, tz).split(' ').slice(1).join(' ')}` : fmtWeekdayTime(at, tz);
            return (
              <tr key={e.id}>
                <td className="t3" style={{ whiteSpace: 'nowrap', fontSize: 13.5, fontWeight: 600 }}>
                  <time dateTime={at.toISOString()}>{when}</time>
                </td>
                <td style={{ fontWeight: 700 }}>{e.actor_name ?? 'Setup'}</td>
                <td className="t2" style={{ whiteSpace: 'normal' }}>
                  {e.detail}
                </td>
              </tr>
            );
          })}
          {events.length === 0 ? (
            <tr>
              <td colSpan={3} className="t3">
                Nothing yet.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  );
}

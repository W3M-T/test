import type { Db, Queryable } from './db/index.ts';
import { logEvent } from './audit.ts';
import { addDays, fmtDayTime, nextShowDate, parseYmd, scheduleFor, weekdayOf, ymdString, type Ymd } from './time.ts';

export interface Week {
  id: number;
  show_date: string;
  board_tz: string;
  opens_at: Date;
  locks_at: Date;
  show_at: Date;
  rollover_at: Date;
  closed_at: Date | null;
}

export type WeekStatus = 'open' | 'locked' | 'archived';

function weekColumns(a = ''): string {
  return `${a}id, to_char(${a}show_date, 'YYYY-MM-DD') as show_date, ${a}board_tz, ${a}opens_at, ${a}locks_at,
    ${a}show_at, ${a}rollover_at, ${a}closed_at`;
}
const WEEK_COLUMNS = weekColumns();

/** Decided from stored timestamps on every request; no job has to run. */
export function weekStatus(w: Week, now: Date): WeekStatus {
  if (w.closed_at || now >= w.show_at) return 'archived';
  if (now >= w.locks_at) return 'locked';
  return 'open';
}

export async function getWeekById(q: Queryable, id: number, forUpdate = false): Promise<Week | null> {
  const r = await q.query<Week>(`select ${WEEK_COLUMNS} from weeks where id = $1${forUpdate ? ' for update' : ''}`, [id]);
  return r.rows[0] ?? null;
}

export async function getWeekByShowDate(q: Queryable, showDate: string): Promise<Week | null> {
  const r = await q.query<Week>(`select ${WEEK_COLUMNS} from weeks where show_date = $1::date`, [showDate]);
  return r.rows[0] ?? null;
}

/**
 * The board shown now: the earliest week that has not been closed and has not rolled over. If there
 * is none, the next week is created on the spot (rollover needs no scheduled job).
 */
export async function getCurrentWeek(db: Db, now: Date, tz: string): Promise<Week> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await db.query<Week>(
      `select ${WEEK_COLUMNS} from weeks where closed_at is null and rollover_at > $1 order by show_at limit 1`,
      [now],
    );
    if (r.rows[0]) return r.rows[0];

    let showDate: Ymd = nextShowDate(now, tz);
    // Never go back before a week that already exists (closed early or moved): start on the first
    // Monday after the latest one.
    const latest = (
      await db.query<{ d: string | null }>(`select to_char(max(show_date), 'YYYY-MM-DD') as d from weeks`)
    ).rows[0]?.d;
    const latestYmd = latest ? parseYmd(latest) : null;
    if (latestYmd && ymdString(latestYmd) >= ymdString(showDate)) {
      showDate = addDays(latestYmd, ((1 - weekdayOf(latestYmd) + 7) % 7) || 7);
    }
    const s = scheduleFor(showDate, tz);
    // If the previous board was closed early the new one opens now rather than next Tuesday.
    const opensAt = s.opensAt < now ? s.opensAt : now;
    await db.query(
      `insert into weeks (show_date, board_tz, opens_at, locks_at, show_at, rollover_at, created_at)
       values ($1::date, $2, $3, $4, $5, $6, $7)
       on conflict (show_date) do nothing`,
      [s.showDate, tz, opensAt, s.locksAt, s.showAt, s.rolloverAt, now],
    );
  }
  throw new Error('Could not determine the current week');
}

export interface PastWeek extends Week {
  topic_count: number;
  pick_count: number;
}

/** Archived weeks, newest first: closed early, or past their show time. */
export async function listPastWeeks(q: Queryable, now: Date): Promise<PastWeek[]> {
  const r = await q.query<PastWeek>(
    `select ${weekColumns('w.')},
       (select count(*)::int from topics t where t.week_id = w.id and t.withdrawn_at is null and t.removed_at is null) as topic_count,
       (select count(*)::int from selections s where s.week_id = w.id) as pick_count
       from weeks w
      where w.closed_at is not null or w.show_at <= $1
      order by w.show_date desc`,
    [now],
  );
  return r.rows;
}

export class WeekError extends Error {}

/** Admin: move a week's show date (and time); lock and rollover move with it. */
export async function moveShowDate(
  db: Db,
  input: { adminId: number; weekId: number; showDate: string; hour: number; minute: number; now: Date },
): Promise<Week> {
  const ymd = parseYmd(input.showDate);
  if (!ymd) throw new WeekError('Pick a valid date.');
  if (!(input.hour >= 0 && input.hour <= 23 && input.minute >= 0 && input.minute <= 59)) {
    throw new WeekError('Pick a valid time.');
  }
  return db.tx(async (q) => {
    const w = await getWeekById(q, input.weekId, true);
    if (!w) throw new WeekError('Week not found.');
    if (weekStatus(w, input.now) === 'archived') throw new WeekError('That week is archived.');
    const s = scheduleFor(ymd, w.board_tz, { hour: input.hour, minute: input.minute });
    if (s.showAt <= input.now) throw new WeekError('The new show time is already past.');
    const clash = await q.query(`select 1 from weeks where show_date = $1::date and id <> $2`, [s.showDate, w.id]);
    if (clash.rowCount) throw new WeekError('Another week already uses that show date.');
    await q.query(
      `update weeks set show_date = $2::date, locks_at = $3, show_at = $4, rollover_at = $5 where id = $1`,
      [w.id, s.showDate, s.locksAt, s.showAt, s.rolloverAt],
    );
    await logEvent(q, {
      at: input.now,
      actorId: input.adminId,
      kind: 'week_moved',
      weekId: w.id,
      detail: `Moved the show from ${fmtDayTime(w.show_at, w.board_tz)} to ${fmtDayTime(s.showAt, w.board_tz)}`,
    });
    return (await getWeekById(q, w.id))!;
  });
}

/** Admin: reopen (or extend) submissions until a chosen time before the show. */
export async function reopenSubmissions(
  db: Db,
  input: { adminId: number; weekId: number; until: Date; now: Date },
): Promise<Week> {
  return db.tx(async (q) => {
    const w = await getWeekById(q, input.weekId, true);
    if (!w) throw new WeekError('Week not found.');
    if (weekStatus(w, input.now) === 'archived') throw new WeekError('That week is archived.');
    if (input.until <= input.now) throw new WeekError('Pick a time in the future.');
    if (input.until > w.show_at) throw new WeekError('Submissions must close before the show.');
    await q.query(`update weeks set locks_at = $2 where id = $1`, [w.id, input.until]);
    await logEvent(q, {
      at: input.now,
      actorId: input.adminId,
      kind: 'week_reopened',
      weekId: w.id,
      detail: `Reopened submissions until ${fmtDayTime(input.until, w.board_tz)}`,
    });
    return (await getWeekById(q, w.id))!;
  });
}

/** Admin: close the week now. It archives at once and the next board opens. */
export async function closeWeekNow(db: Db, input: { adminId: number; weekId: number; now: Date }): Promise<void> {
  await db.tx(async (q) => {
    const w = await getWeekById(q, input.weekId, true);
    if (!w) throw new WeekError('Week not found.');
    if (w.closed_at) throw new WeekError('That week is already closed.');
    await q.query(`update weeks set closed_at = $2 where id = $1`, [w.id, input.now]);
    await logEvent(q, {
      at: input.now,
      actorId: input.adminId,
      kind: 'week_closed',
      weekId: w.id,
      detail: `Closed the week of ${fmtDayTime(w.show_at, w.board_tz)}`,
    });
  });
}

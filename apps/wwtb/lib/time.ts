// Board time zone arithmetic with Intl only. All instants are stored in UTC; every local time is
// computed from the board's wall clock for that particular date, so DST weekends come out right.
import { SHOW_TIME } from './config.ts';

export interface Ymd {
  y: number;
  m: number; // 1-12
  d: number;
}

export interface LocalParts extends Ymd {
  hour: number;
  minute: number;
  second: number;
  weekday: number; // 0 = Sunday
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function partsFmt(tz: string) {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
      weekday: 'short',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function localParts(date: Date, tz: string): LocalParts {
  const p: Record<string, string> = {};
  for (const part of partsFmt(tz).formatToParts(date)) p[part.type] = part.value;
  return {
    y: Number(p.year),
    m: Number(p.month),
    d: Number(p.day),
    hour: Number(p.hour) % 24,
    minute: Number(p.minute),
    second: Number(p.second),
    weekday: WD.indexOf(p.weekday ?? ''),
  };
}

/** Offset of tz from UTC at the given instant, in milliseconds (Chicago: -5h or -6h). */
function offsetAt(date: Date, tz: string): number {
  const p = localParts(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hour, p.minute, p.second);
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/**
 * The UTC instant of a wall-clock time in tz. For a time skipped by DST (spring forward) it returns
 * the instant after the gap; for a repeated time (fall back) it returns the first occurrence.
 */
export function zonedToUtc(ymd: Ymd, hour: number, minute: number, second: number, tz: string): Date {
  const wall = Date.UTC(ymd.y, ymd.m - 1, ymd.d, hour, minute, second);
  // Try both offsets that are in effect around this wall time and keep the one that round-trips.
  const o1 = offsetAt(new Date(wall), tz);
  const o2 = offsetAt(new Date(wall - o1), tz);
  const candidates = [wall - o1, wall - o2].sort((a, b) => a - b);
  for (const c of candidates) {
    const p = localParts(new Date(c), tz);
    if (p.y === ymd.y && p.m === ymd.m && p.d === ymd.d && p.hour === hour && p.minute === minute) {
      return new Date(c);
    }
  }
  return new Date(Math.max(...candidates));
}

export function addDays(ymd: Ymd, n: number): Ymd {
  const t = new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function weekdayOf(ymd: Ymd): number {
  return new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d)).getUTCDay();
}

export function ymdString(ymd: Ymd): string {
  return `${ymd.y}-${String(ymd.m).padStart(2, '0')}-${String(ymd.d).padStart(2, '0')}`;
}

export function parseYmd(s: string): Ymd | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const ymd = { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
  const back = addDays(ymd, 0);
  if (back.y !== ymd.y || back.m !== ymd.m || back.d !== ymd.d) return null;
  return ymd;
}

/** Parses an <input type="datetime-local"> value as board-local time. */
export function parseLocalDateTime(s: string, tz: string): Date | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(s.trim());
  if (!m) return null;
  const ymd = parseYmd(m[1]!);
  const h = Number(m[2]);
  const mi = Number(m[3]);
  if (!ymd || h > 23 || mi > 59) return null;
  return zonedToUtc(ymd, h, mi, Number(m[4] ?? 0), tz);
}

export function toLocalDateTimeInput(date: Date, tz: string): string {
  const p = localParts(date, tz);
  return `${ymdString(p)}T${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}

export interface WeekSchedule {
  showDate: string;
  opensAt: Date;
  locksAt: Date;
  showAt: Date;
  rolloverAt: Date;
}

/**
 * The cycle for a show on showDate (normally a Monday):
 * opens Tuesday 12:00 AM six days before, locks at 12:00:00 AM two days before (so Friday
 * 11:59:59 PM is the last accepted second), show at 5:30 PM, next board at 12:00 AM the day after.
 */
export function scheduleFor(showDate: Ymd, tz: string, showTime = SHOW_TIME): WeekSchedule {
  return {
    showDate: ymdString(showDate),
    opensAt: zonedToUtc(addDays(showDate, -6), 0, 0, 0, tz),
    locksAt: zonedToUtc(addDays(showDate, -2), 0, 0, 0, tz),
    showAt: zonedToUtc(showDate, showTime.hour, showTime.minute, 0, tz),
    rolloverAt: zonedToUtc(addDays(showDate, 1), 0, 0, 0, tz),
  };
}

/** The Monday whose board is current at `at`: today if it is Monday, else the coming Monday. */
export function nextShowDate(at: Date, tz: string): Ymd {
  const p = localParts(at, tz);
  return addDays(p, (1 - p.weekday + 7) % 7);
}

// ---- Display (always board time zone) ----

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function dtf(tz: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  const key = tz + JSON.stringify(opts);
  let f = dtfCache.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, ...opts });
    dtfCache.set(key, f);
  }
  return f;
}

/** "11:20 AM" */
export function fmtTime(date: Date, tz: string): string {
  return dtf(tz, { hour: 'numeric', minute: '2-digit', hour12: true }).format(date);
}
/** "Thu 11:20 AM" */
export function fmtWeekdayTime(date: Date, tz: string): string {
  return `${dtf(tz, { weekday: 'short' }).format(date)} ${fmtTime(date, tz)}`;
}
/** "Mon Dec 14" */
export function fmtDay(date: Date, tz: string): string {
  return dtf(tz, { weekday: 'short', month: 'short', day: 'numeric' }).format(date).replace(',', '');
}
/** "Mon Dec 14 · 5:30 PM CT" */
export function fmtDayTime(date: Date, tz: string): string {
  return `${fmtDay(date, tz)} · ${fmtTime(date, tz)} CT`;
}
/** "Friday" */
export function fmtWeekdayLong(date: Date, tz: string): string {
  return dtf(tz, { weekday: 'long' }).format(date);
}
/** "Mon Dec 7" for a show date string. */
export function fmtShowDate(showDate: string): string {
  const ymd = parseYmd(showDate)!;
  return fmtDay(new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d, 12)), 'UTC');
}

/**
 * The last accepted moment before a cutoff, as people say it: a lock at Saturday 12:00:00 AM reads
 * "Friday 11:59 PM".
 */
export function fmtCutoff(locksAt: Date, tz: string): string {
  const last = new Date(locksAt.getTime() - 1000);
  return `${fmtWeekdayLong(last, tz)} ${fmtTime(last, tz)}`;
}

export function fmtTimeLeft(ms: number): string {
  if (ms <= 0) return 'Closing now.';
  const min = Math.ceil(ms / 60_000);
  if (min < 60) return min === 1 ? 'About a minute left.' : `About ${min} minutes left.`;
  const hours = Math.round(ms / 3_600_000);
  if (hours < 24) return hours === 1 ? 'About an hour left.' : `About ${hours} hours left.`;
  const halfDays = Math.round(ms / 43_200_000);
  const days = Math.floor(halfDays / 2);
  const half = halfDays % 2 === 1;
  if (days === 1) return half ? 'About a day and a half left.' : 'About a day left.';
  return half ? `About ${days} and a half days left.` : `About ${days} days left.`;
}

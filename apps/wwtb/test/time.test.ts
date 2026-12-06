// Acceptance check 5: lock and show times are right in the weeks daylight saving starts and ends.
import { describe, expect, it } from 'vitest';
import {
  fmtCutoff,
  fmtDayTime,
  fmtTimeLeft,
  localParts,
  nextShowDate,
  parseLocalDateTime,
  scheduleFor,
  zonedToUtc,
} from '../lib/time.ts';
import { getCurrentWeek, weekStatus } from '../lib/weeks.ts';
import { ct, freshDb, TZ } from './helpers.ts';

describe('Central time arithmetic', () => {
  it('converts wall time to UTC in standard and daylight time', () => {
    expect(zonedToUtc({ y: 2026, m: 12, d: 14 }, 17, 30, 0, TZ).toISOString()).toBe('2026-12-14T23:30:00.000Z'); // CST, UTC-6
    expect(zonedToUtc({ y: 2026, m: 7, d: 13 }, 17, 30, 0, TZ).toISOString()).toBe('2026-07-13T22:30:00.000Z'); // CDT, UTC-5
  });

  it('handles the skipped and repeated hours', () => {
    // 2027-03-14 02:30 does not exist in Chicago: the instant after the gap is used.
    expect(zonedToUtc({ y: 2027, m: 3, d: 14 }, 2, 30, 0, TZ).toISOString()).toBe('2027-03-14T08:30:00.000Z');
    // 2026-11-01 01:30 happens twice: the first (CDT) is used.
    expect(zonedToUtc({ y: 2026, m: 11, d: 1 }, 1, 30, 0, TZ).toISOString()).toBe('2026-11-01T06:30:00.000Z');
  });
});

describe('week schedule', () => {
  it('a normal week: opens Tue 12:00 AM, locks Sat 12:00:00 AM, show Mon 5:30 PM, rollover Tue', () => {
    const s = scheduleFor({ y: 2026, m: 12, d: 14 }, TZ);
    expect(s.opensAt).toEqual(ct('2026-12-08'));
    expect(s.locksAt).toEqual(ct('2026-12-12'));
    expect(s.showAt).toEqual(ct('2026-12-14', '17:30:00'));
    expect(s.rolloverAt).toEqual(ct('2026-12-15'));
    expect(fmtCutoff(s.locksAt, TZ)).toBe('Friday 11:59 PM');
    expect(fmtDayTime(s.showAt, TZ)).toBe('Mon Dec 14 · 5:30 PM CT');
  });

  it('DST starts (Sun Mar 14 2027) between the lock and the show', () => {
    const s = scheduleFor({ y: 2027, m: 3, d: 15 }, TZ);
    // Lock: Saturday Mar 13 00:00 CST = 06:00Z. Show: Monday Mar 15 17:30 CDT = 22:30Z.
    expect(s.locksAt.toISOString()).toBe('2027-03-13T06:00:00.000Z');
    expect(s.showAt.toISOString()).toBe('2027-03-15T22:30:00.000Z');
    expect(s.rolloverAt.toISOString()).toBe('2027-03-16T05:00:00.000Z');
    const lockLocal = localParts(new Date(s.locksAt.getTime() - 1000), TZ);
    expect([lockLocal.weekday, lockLocal.hour, lockLocal.minute, lockLocal.second]).toEqual([5, 23, 59, 59]);
    const showLocal = localParts(s.showAt, TZ);
    expect([showLocal.weekday, showLocal.hour, showLocal.minute]).toEqual([1, 17, 30]);
    expect(fmtCutoff(s.locksAt, TZ)).toBe('Friday 11:59 PM');
  });

  it('DST ends (Sun Nov 1 2026) between the lock and the show', () => {
    const s = scheduleFor({ y: 2026, m: 11, d: 2 }, TZ);
    // Lock: Saturday Oct 31 00:00 CDT = 05:00Z. Show: Monday Nov 2 17:30 CST = 23:30Z.
    expect(s.locksAt.toISOString()).toBe('2026-10-31T05:00:00.000Z');
    expect(s.showAt.toISOString()).toBe('2026-11-02T23:30:00.000Z');
    const showLocal = localParts(s.showAt, TZ);
    expect([showLocal.weekday, showLocal.hour, showLocal.minute]).toEqual([1, 17, 30]);
    expect(fmtDayTime(s.showAt, TZ)).toBe('Mon Nov 2 · 5:30 PM CT');
  });

  it('the week after DST changes keeps the same local times', () => {
    const march = scheduleFor({ y: 2027, m: 3, d: 22 }, TZ);
    expect(march.locksAt.toISOString()).toBe('2027-03-20T05:00:00.000Z');
    const nov = scheduleFor({ y: 2026, m: 11, d: 9 }, TZ);
    expect(nov.locksAt.toISOString()).toBe('2026-11-07T06:00:00.000Z');
  });

  it('picks the coming Monday as the show date', () => {
    expect(nextShowDate(ct('2026-12-08', '00:00:00'), TZ)).toMatchObject({ y: 2026, m: 12, d: 14 }); // Tuesday
    expect(nextShowDate(ct('2026-12-14', '23:59:00'), TZ)).toMatchObject({ y: 2026, m: 12, d: 14 }); // Monday night
    expect(nextShowDate(ct('2026-12-15', '00:00:00'), TZ)).toMatchObject({ y: 2026, m: 12, d: 21 }); // Tuesday
  });

  it('parses a datetime-local value as Central time', () => {
    expect(parseLocalDateTime('2026-12-13T20:00', TZ)?.toISOString()).toBe('2026-12-14T02:00:00.000Z');
    expect(parseLocalDateTime('garbage', TZ)).toBeNull();
  });

  it('describes the time left', () => {
    expect(fmtTimeLeft(36 * 3600_000)).toBe('About a day and a half left.');
    expect(fmtTimeLeft(5 * 3600_000)).toBe('About 5 hours left.');
    expect(fmtTimeLeft(10 * 60_000)).toBe('About 10 minutes left.');
  });
});

describe('weeks in the database across DST', () => {
  it('creates the DST-start and DST-end weeks with correct UTC times and statuses', async () => {
    const db = await freshDb();
    const march = await getCurrentWeek(db, ct('2027-03-09', '10:00:00'), TZ);
    expect(march.show_date).toBe('2027-03-15');
    expect(march.locks_at.toISOString()).toBe('2027-03-13T06:00:00.000Z');
    expect(march.show_at.toISOString()).toBe('2027-03-15T22:30:00.000Z');
    expect(weekStatus(march, ct('2027-03-12', '23:59:59'))).toBe('open');
    expect(weekStatus(march, ct('2027-03-13', '00:00:00'))).toBe('locked');
    expect(weekStatus(march, ct('2027-03-15', '17:29:59'))).toBe('locked');
    expect(weekStatus(march, ct('2027-03-15', '17:30:00'))).toBe('archived');
    await db.close();

    const db2 = await freshDb();
    const nov = await getCurrentWeek(db2, ct('2026-10-27', '10:00:00'), TZ);
    expect(nov.show_date).toBe('2026-11-02');
    expect(weekStatus(nov, ct('2026-10-30', '23:59:59'))).toBe('open');
    expect(weekStatus(nov, ct('2026-10-31', '00:00:00'))).toBe('locked');
    expect(weekStatus(nov, ct('2026-11-02', '17:29:59'))).toBe('locked');
    expect(weekStatus(nov, ct('2026-11-02', '17:30:00'))).toBe('archived');
    await db2.close();
  });
});

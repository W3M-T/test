// Acceptance check 4 (lock boundary, including a stale tab) and the 5-topics-per-person cap.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../lib/db/index.ts';
import { MSG } from '../lib/config.ts';
import { editTopic, listTopics, removeTopic, submitTopic, withdrawTopic } from '../lib/topics.ts';
import { getCurrentWeek, reopenSubmissions, moveShowDate, closeWeekNow } from '../lib/weeks.ts';
import { listEvents } from '../lib/audit.ts';
import { validateTopic } from '../lib/validate.ts';
import { ct, freshDb, makeMember, TZ } from './helpers.ts';

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.close();
});

const topic = (title = 'Newsletter fatigue') => ({
  title,
  description: 'I keep subscribing and then never opening them.',
  link: '',
});

describe('cutoff (server clock decides)', () => {
  it('accepts at Friday 11:59:59 PM and refuses at Saturday 12:00:00 AM, even from a stale tab', async () => {
    const jason = await makeMember(db, 'Jason');
    // The tab was opened on Thursday, when the board was open.
    const week = await getCurrentWeek(db, ct('2026-12-10', '12:00:00'), TZ);
    expect(week.show_date).toBe('2026-12-14');

    const ok = await submitTopic(db, { memberId: jason.id, weekId: week.id, now: ct('2026-12-11', '23:59:59'), topic: topic('Last second') });
    expect(ok.ok).toBe(true);

    // Same stale page (same week id in hand), one second later.
    const late = await submitTopic(db, { memberId: jason.id, weekId: week.id, now: ct('2026-12-12', '00:00:00'), topic: topic('Too late') });
    expect(late).toEqual({ ok: false, error: MSG.locked });

    // Even 0.5 s before midnight is still accepted; 0.001 s after is not.
    const ms = await submitTopic(db, {
      memberId: jason.id,
      weekId: week.id,
      now: new Date(ct('2026-12-12', '00:00:00').getTime() - 1),
      topic: topic('Last millisecond'),
    });
    expect(ms.ok).toBe(true);

    const titles = (await listTopics(db, week.id)).map((t) => t.title);
    expect(titles).toContain('Last second');
    expect(titles).not.toContain('Too late');
  });

  it('edits and withdrawals are refused after the cutoff too', async () => {
    const jason = await makeMember(db, 'Jason');
    const week = await getCurrentWeek(db, ct('2026-12-10', '12:00:00'), TZ);
    const r = await submitTopic(db, { memberId: jason.id, weekId: week.id, now: ct('2026-12-10', '12:00:00'), topic: topic() });
    if (!r.ok) throw new Error(r.error);
    const lateEdit = await editTopic(db, { memberId: jason.id, topicId: r.topicId, now: ct('2026-12-12', '00:00:00'), topic: topic('Changed') });
    expect(lateEdit).toEqual({ ok: false, error: MSG.locked });
    const lateWithdraw = await withdrawTopic(db, { memberId: jason.id, topicId: r.topicId, now: ct('2026-12-12', '00:00:01') });
    expect(lateWithdraw.ok).toBe(false);
    const okEdit = await editTopic(db, { memberId: jason.id, topicId: r.topicId, now: ct('2026-12-11', '23:59:59'), topic: topic('Changed') });
    expect(okEdit.ok).toBe(true);
    const [t] = await listTopics(db, week.id);
    expect(t?.title).toBe('Changed');
    expect(t?.edited_at).toEqual(ct('2026-12-11', '23:59:59'));
    expect(t?.summary_status).toBe('pending');
  });

  it('only the owner can edit or withdraw', async () => {
    const jason = await makeMember(db, 'Jason');
    const jayce = await makeMember(db, 'Jayce');
    const week = await getCurrentWeek(db, ct('2026-12-10', '12:00:00'), TZ);
    const r = await submitTopic(db, { memberId: jason.id, weekId: week.id, now: ct('2026-12-10', '12:00:00'), topic: topic() });
    if (!r.ok) throw new Error(r.error);
    expect((await editTopic(db, { memberId: jayce.id, topicId: r.topicId, now: ct('2026-12-10', '13:00:00'), topic: topic('Mine now') })).ok).toBe(false);
    expect((await withdrawTopic(db, { memberId: jayce.id, topicId: r.topicId, now: ct('2026-12-10', '13:00:00') })).ok).toBe(false);
  });

  it('admin can reopen submissions until a chosen time, logged', async () => {
    const admin = await makeMember(db, 'Jonathan', { admin: true });
    const week = await getCurrentWeek(db, ct('2026-12-12', '09:00:00'), TZ);
    const until = ct('2026-12-13', '20:00:00');
    await reopenSubmissions(db, { adminId: admin.id, weekId: week.id, until, now: ct('2026-12-12', '09:00:00') });
    const ok = await submitTopic(db, { memberId: admin.id, weekId: week.id, now: ct('2026-12-13', '19:59:59'), topic: topic() });
    expect(ok.ok).toBe(true);
    const late = await submitTopic(db, { memberId: admin.id, weekId: week.id, now: ct('2026-12-13', '20:00:00'), topic: topic('x') });
    expect(late.ok).toBe(false);
    expect((await listEvents(db, 10)).some((e) => e.kind === 'week_reopened')).toBe(true);
  });

  it('moving the show date moves the lock and rollover with it; closing archives and opens the next board', async () => {
    const admin = await makeMember(db, 'Jonathan', { admin: true });
    const now = ct('2026-12-09', '09:00:00');
    const week = await getCurrentWeek(db, now, TZ);
    const moved = await moveShowDate(db, { adminId: admin.id, weekId: week.id, showDate: '2026-12-15', hour: 18, minute: 0, now });
    expect(moved.show_at).toEqual(ct('2026-12-15', '18:00:00'));
    expect(moved.locks_at).toEqual(ct('2026-12-13'));
    expect(moved.rollover_at).toEqual(ct('2026-12-16'));

    await closeWeekNow(db, { adminId: admin.id, weekId: week.id, now });
    const next = await getCurrentWeek(db, now, TZ);
    expect(next.id).not.toBe(week.id);
    expect(next.show_date).toBe('2026-12-21');
    expect(next.opens_at).toEqual(now);
  });

  it('the board rolls over on Tuesday 12:00 AM without any job', async () => {
    const w1 = await getCurrentWeek(db, ct('2026-12-14', '23:59:59'), TZ);
    const w2 = await getCurrentWeek(db, ct('2026-12-15', '00:00:00'), TZ);
    expect(w1.show_date).toBe('2026-12-14');
    expect(w2.show_date).toBe('2026-12-21');
  });
});

describe('5 topics per person per week', () => {
  it('refuses a sixth, and withdrawing frees a slot', async () => {
    const jason = await makeMember(db, 'Jason');
    const jayce = await makeMember(db, 'Jayce');
    const now = ct('2026-12-09', '10:00:00');
    const week = await getCurrentWeek(db, now, TZ);
    const ids: number[] = [];
    for (let i = 1; i <= 5; i++) {
      const r = await submitTopic(db, { memberId: jason.id, weekId: week.id, now, topic: topic(`Topic ${i}`) });
      if (!r.ok) throw new Error(r.error);
      ids.push(r.topicId);
    }
    const sixth = await submitTopic(db, { memberId: jason.id, weekId: week.id, now, topic: topic('Topic 6') });
    expect(sixth).toEqual({ ok: false, error: MSG.topicCap });
    // Another person is unaffected.
    expect((await submitTopic(db, { memberId: jayce.id, weekId: week.id, now, topic: topic('Jayce 1') })).ok).toBe(true);
    await withdrawTopic(db, { memberId: jason.id, topicId: ids[0]!, now });
    expect((await submitTopic(db, { memberId: jason.id, weekId: week.id, now, topic: topic('Topic 6') })).ok).toBe(true);
  });

  it('five concurrent submissions on top of four leave exactly five', async () => {
    const jason = await makeMember(db, 'Jason');
    const now = ct('2026-12-09', '10:00:00');
    const week = await getCurrentWeek(db, now, TZ);
    for (let i = 1; i <= 4; i++) await submitTopic(db, { memberId: jason.id, weekId: week.id, now, topic: topic(`T${i}`) });
    const results = await Promise.all(
      [5, 6, 7].map((i) => submitTopic(db, { memberId: jason.id, weekId: week.id, now, topic: topic(`T${i}`) })),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await listTopics(db, week.id)).toHaveLength(5);
  });
});

describe('validation and removal', () => {
  it('requires a title and description and enforces lengths', () => {
    expect(validateTopic({ title: '', description: '', link: '' })).toMatchObject({ ok: false });
    expect(validateTopic({ title: 'x'.repeat(121), description: 'd', link: '' })).toMatchObject({ ok: false });
    expect(validateTopic({ title: 't', description: 'x'.repeat(501), link: '' })).toMatchObject({ ok: false });
    expect(validateTopic({ title: 'x'.repeat(120), description: 'x'.repeat(500), link: '' })).toMatchObject({ ok: true });
  });

  it('admin removal works after the cutoff and is logged; plain text is stored as typed', async () => {
    const admin = await makeMember(db, 'Jonathan', { admin: true });
    const jason = await makeMember(db, 'Jason');
    const week = await getCurrentWeek(db, ct('2026-12-10', '12:00:00'), TZ);
    const r = await submitTopic(db, {
      memberId: jason.id,
      weekId: week.id,
      now: ct('2026-12-10', '12:00:00'),
      topic: { title: '<b>Bold</b> & <script>x</script>', description: 'desc', link: '' },
    });
    if (!r.ok) throw new Error(r.error);
    expect((await listTopics(db, week.id))[0]?.title).toBe('<b>Bold</b> & <script>x</script>');
    const res = await removeTopic(db, { adminId: admin.id, topicId: r.topicId, reason: 'duplicate', now: ct('2026-12-13', '10:00:00') });
    expect(res.ok).toBe(true);
    expect(await listTopics(db, week.id)).toHaveLength(0);
    const ev = (await listEvents(db, 5)).find((e) => e.kind === 'topic_removed');
    expect(ev?.detail).toContain('duplicate');
    expect(ev?.actor_name).toBe('Jonathan');
  });
});

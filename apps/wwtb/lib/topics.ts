import type { Db, Queryable } from './db/index.ts';
import { logEvent, quote } from './audit.ts';
import { MAX_TOPICS_PER_PERSON, MSG } from './config.ts';
import { getWeekById, weekStatus, type Week } from './weeks.ts';
import { validateTopic, type FieldErrors, type TopicInput } from './validate.ts';
import { renumberAfterRemoval } from './selections.ts';

export interface TopicRow {
  id: number;
  week_id: number;
  member_id: number;
  member_name: string;
  member_hue: number | null;
  title: string;
  description: string;
  link: string | null;
  summary: string | null;
  summary_status: 'pending' | 'ready' | 'failed';
  summary_note: 'description_only' | 'limit' | null;
  summary_runs: number;
  summary_requested_at: Date | null;
  created_at: Date;
  edited_at: Date | null;
  position: number | null;
}

export type TopicResult =
  | { ok: true; topicId: number }
  | { ok: false; error: string; fieldErrors?: FieldErrors };

const TOPIC_SELECT = `
  select t.id, t.week_id, t.member_id, m.display_name as member_name, m.hue as member_hue,
         t.title, t.description, t.link, t.summary, t.summary_status, t.summary_note, t.summary_runs,
         t.summary_requested_at, t.created_at, t.edited_at, s.position
    from topics t
    join members m on m.id = t.member_id
    left join selections s on s.topic_id = t.id and s.week_id = t.week_id`;

/** Every live topic of a week, newest first. */
export async function listTopics(q: Queryable, weekId: number): Promise<TopicRow[]> {
  const r = await q.query<TopicRow>(
    `${TOPIC_SELECT}
     where t.week_id = $1 and t.withdrawn_at is null and t.removed_at is null
     order by t.created_at desc, t.id desc`,
    [weekId],
  );
  return r.rows;
}

export async function getTopic(q: Queryable, id: number): Promise<TopicRow | null> {
  const r = await q.query<TopicRow>(`${TOPIC_SELECT} where t.id = $1 and t.withdrawn_at is null and t.removed_at is null`, [id]);
  return r.rows[0] ?? null;
}

export async function countMemberTopics(q: Queryable, weekId: number, memberId: number): Promise<number> {
  const r = await q.query<{ n: number }>(
    `select count(*)::int as n from topics where week_id = $1 and member_id = $2 and withdrawn_at is null and removed_at is null`,
    [weekId, memberId],
  );
  return r.rows[0]?.n ?? 0;
}

function openCheck(w: Week | null, now: Date): string | null {
  if (!w) return 'That board no longer exists.';
  const st = weekStatus(w, now);
  if (st === 'archived') return MSG.archived;
  if (st === 'locked') return MSG.locked;
  return null;
}

/**
 * Adds a topic to the given week. The server clock decides: accepted while now < locks_at (Friday
 * 11:59:59 PM is the last accepted second), refused from Saturday 12:00:00 AM whatever the page said.
 * The submitter always comes from the session.
 */
export async function submitTopic(
  db: Db,
  input: { memberId: number; weekId: number; now: Date; topic: TopicInput },
): Promise<TopicResult> {
  const v = validateTopic(input.topic);
  if (!v.ok) return { ok: false, error: 'Check the highlighted fields.', fieldErrors: v.errors };
  return db.tx(async (q) => {
    const w = await getWeekById(q, input.weekId, true);
    const closed = openCheck(w, input.now);
    if (closed) return { ok: false, error: closed };
    if ((await countMemberTopics(q, input.weekId, input.memberId)) >= MAX_TOPICS_PER_PERSON) {
      return { ok: false, error: MSG.topicCap };
    }
    const r = await q.query<{ id: number }>(
      `insert into topics (week_id, member_id, title, description, link, summary_status, summary_requested_at, created_at)
       values ($1, $2, $3, $4, $5, 'pending', $6, $6) returning id`,
      [input.weekId, input.memberId, v.values.title, v.values.description, v.values.link, input.now],
    );
    const id = r.rows[0]!.id;
    await logEvent(q, {
      at: input.now,
      actorId: input.memberId,
      kind: 'topic_added',
      weekId: input.weekId,
      topicId: id,
      detail: `Added ${quote(v.values.title)}`,
    });
    return { ok: true, topicId: id };
  });
}

async function lockOwnTopic(q: Queryable, topicId: number, memberId: number) {
  const r = await q.query<{ id: number; week_id: number; member_id: number; title: string }>(
    `select id, week_id, member_id, title from topics
      where id = $1 and withdrawn_at is null and removed_at is null for update`,
    [topicId],
  );
  const t = r.rows[0];
  if (!t || t.member_id !== memberId) return null;
  return t;
}

/** Edits your own topic until the cutoff. Re-runs the summary and marks it edited. */
export async function editTopic(
  db: Db,
  input: { memberId: number; topicId: number; now: Date; topic: TopicInput },
): Promise<TopicResult> {
  const v = validateTopic(input.topic);
  if (!v.ok) return { ok: false, error: 'Check the highlighted fields.', fieldErrors: v.errors };
  return db.tx(async (q) => {
    const t = await lockOwnTopic(q, input.topicId, input.memberId);
    if (!t) return { ok: false, error: 'You can only edit your own topics.' };
    const w = await getWeekById(q, t.week_id, true);
    const closed = openCheck(w, input.now);
    if (closed) return { ok: false, error: closed };
    await q.query(
      `update topics set title = $2, description = $3, link = $4, edited_at = $5,
              summary = null, summary_status = 'pending', summary_note = null,
              summary_version = summary_version + 1, summary_requested_at = $5
        where id = $1`,
      [t.id, v.values.title, v.values.description, v.values.link, input.now],
    );
    await logEvent(q, {
      at: input.now,
      actorId: input.memberId,
      kind: 'topic_edited',
      weekId: t.week_id,
      topicId: t.id,
      detail: `Edited ${quote(v.values.title)}`,
    });
    return { ok: true, topicId: t.id };
  });
}

/** Withdraws your own topic until the cutoff. */
export async function withdrawTopic(
  db: Db,
  input: { memberId: number; topicId: number; now: Date },
): Promise<TopicResult> {
  return db.tx(async (q) => {
    const t = await lockOwnTopic(q, input.topicId, input.memberId);
    if (!t) return { ok: false, error: 'You can only withdraw your own topics.' };
    const w = await getWeekById(q, t.week_id, true);
    const closed = openCheck(w, input.now);
    if (closed) return { ok: false, error: closed };
    await q.query(`update topics set withdrawn_at = $2 where id = $1`, [t.id, input.now]);
    await renumberAfterRemoval(q, t.week_id, t.id);
    await logEvent(q, {
      at: input.now,
      actorId: input.memberId,
      kind: 'topic_withdrawn',
      weekId: t.week_id,
      topicId: t.id,
      detail: `Withdrew ${quote(t.title)}`,
    });
    return { ok: true, topicId: t.id };
  });
}

/** Admin: remove any topic of a week that is not archived. Logged with the reason. */
export async function removeTopic(
  db: Db,
  input: { adminId: number; topicId: number; reason: string; now: Date },
): Promise<TopicResult> {
  const reason = input.reason.trim().slice(0, 200);
  return db.tx(async (q) => {
    const r = await q.query<{ id: number; week_id: number; title: string; member_id: number }>(
      `select id, week_id, title, member_id from topics where id = $1 and withdrawn_at is null and removed_at is null for update`,
      [input.topicId],
    );
    const t = r.rows[0];
    if (!t) return { ok: false, error: 'That topic is already gone.' };
    const w = await getWeekById(q, t.week_id, true);
    if (!w || weekStatus(w, input.now) === 'archived') return { ok: false, error: MSG.archived };
    await q.query(`update topics set removed_at = $2, removed_by = $3, removed_reason = $4 where id = $1`, [
      t.id,
      input.now,
      input.adminId,
      reason || null,
    ]);
    await renumberAfterRemoval(q, t.week_id, t.id);
    await logEvent(q, {
      at: input.now,
      actorId: input.adminId,
      kind: 'topic_removed',
      weekId: t.week_id,
      topicId: t.id,
      subjectMemberId: t.member_id,
      detail: `Removed ${quote(t.title)}${reason ? ` (${reason})` : ''}`,
    });
    return { ok: true, topicId: t.id };
  });
}

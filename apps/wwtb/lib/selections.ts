import type { Db, Queryable } from './db/index.ts';
import { logEvent, quote } from './audit.ts';
import { MAX_PICKS, MSG } from './config.ts';
import { getWeekById, weekStatus } from './weeks.ts';

export type SelectResult = { ok: true; position: number | null } | { ok: false; error: string };

async function lockSelectingWeek(q: Queryable, weekId: number, now: Date): Promise<string | null> {
  // Row lock on the week serializes every select, deselect and reorder for that week, so two
  // people clicking at once are decided one after the other.
  const w = await getWeekById(q, weekId, true);
  if (!w) return 'That board no longer exists.';
  const st = weekStatus(w, now);
  if (st === 'archived') return MSG.archived;
  if (st === 'open') return MSG.notSelecting;
  return null;
}

async function liveTopic(q: Queryable, topicId: number, weekId: number) {
  const r = await q.query<{ id: number; title: string }>(
    `select id, title from topics where id = $1 and week_id = $2 and withdrawn_at is null and removed_at is null`,
    [topicId, weekId],
  );
  return r.rows[0] ?? null;
}

/** Selects a topic into the next free position. Refuses a sixth inside the transaction. */
export async function selectTopic(
  db: Db,
  input: { memberId: number; weekId: number; topicId: number; now: Date },
): Promise<SelectResult> {
  return db.tx(async (q) => {
    const err = await lockSelectingWeek(q, input.weekId, input.now);
    if (err) return { ok: false, error: err };
    const t = await liveTopic(q, input.topicId, input.weekId);
    if (!t) return { ok: false, error: 'That topic is no longer on the board.' };
    const existing = await q.query<{ position: number }>(
      `select position from selections where week_id = $1 and topic_id = $2`,
      [input.weekId, input.topicId],
    );
    if (existing.rows[0]) return { ok: true, position: existing.rows[0].position };
    const n = (await q.query<{ n: number }>(`select count(*)::int as n from selections where week_id = $1`, [input.weekId]))
      .rows[0]!.n;
    if (n >= MAX_PICKS) return { ok: false, error: MSG.fiveSelected };
    const position = n + 1;
    await q.query(
      `insert into selections (week_id, topic_id, position, selected_by, selected_at) values ($1, $2, $3, $4, $5)`,
      [input.weekId, input.topicId, position, input.memberId, input.now],
    );
    await logEvent(q, {
      at: input.now,
      actorId: input.memberId,
      kind: 'selected',
      weekId: input.weekId,
      topicId: input.topicId,
      detail: `Selected ${quote(t.title)} as ${position}`,
    });
    return { ok: true, position };
  });
}

/** Closes the gap a removed pick leaves, keeping the order. */
export async function renumberAfterRemoval(q: Queryable, weekId: number, topicId: number): Promise<number | null> {
  const r = await q.query<{ position: number }>(
    `delete from selections where week_id = $1 and topic_id = $2 returning position`,
    [weekId, topicId],
  );
  const pos = r.rows[0]?.position ?? null;
  if (pos !== null) {
    await q.query(`update selections set position = position - 1 where week_id = $1 and position > $2`, [weekId, pos]);
  }
  return pos;
}

export async function deselectTopic(
  db: Db,
  input: { memberId: number; weekId: number; topicId: number; now: Date },
): Promise<SelectResult> {
  return db.tx(async (q) => {
    const err = await lockSelectingWeek(q, input.weekId, input.now);
    if (err) return { ok: false, error: err };
    const t = await q.query<{ title: string }>(`select title from topics where id = $1`, [input.topicId]);
    const pos = await renumberAfterRemoval(q, input.weekId, input.topicId);
    if (pos === null) return { ok: true, position: null };
    await logEvent(q, {
      at: input.now,
      actorId: input.memberId,
      kind: 'deselected',
      weekId: input.weekId,
      topicId: input.topicId,
      detail: `Deselected ${quote(t.rows[0]?.title ?? 'a topic')} (was ${pos})`,
    });
    return { ok: true, position: null };
  });
}

/** Moves a pick one place up or down by swapping with its neighbour. */
export async function moveSelection(
  db: Db,
  input: { memberId: number; weekId: number; topicId: number; direction: 'up' | 'down'; now: Date },
): Promise<SelectResult> {
  return db.tx(async (q) => {
    const err = await lockSelectingWeek(q, input.weekId, input.now);
    if (err) return { ok: false, error: err };
    const cur = (
      await q.query<{ position: number }>(`select position from selections where week_id = $1 and topic_id = $2`, [
        input.weekId,
        input.topicId,
      ])
    ).rows[0];
    if (!cur) return { ok: false, error: 'That topic is not selected.' };
    const target = cur.position + (input.direction === 'up' ? -1 : 1);
    const other = (
      await q.query<{ topic_id: number }>(`select topic_id from selections where week_id = $1 and position = $2`, [
        input.weekId,
        target,
      ])
    ).rows[0];
    if (!other) return { ok: true, position: cur.position };
    await q.query(`update selections set position = $3 where week_id = $1 and topic_id = $2`, [input.weekId, input.topicId, target]);
    await q.query(`update selections set position = $3 where week_id = $1 and topic_id = $2`, [
      input.weekId,
      other.topic_id,
      cur.position,
    ]);
    const t = await q.query<{ title: string }>(`select title from topics where id = $1`, [input.topicId]);
    await logEvent(q, {
      at: input.now,
      actorId: input.memberId,
      kind: 'reordered',
      weekId: input.weekId,
      topicId: input.topicId,
      detail: `Moved ${quote(t.rows[0]?.title ?? 'a topic')} from ${cur.position} to ${target}`,
    });
    return { ok: true, position: target };
  });
}

export async function countPicks(q: Queryable, weekId: number): Promise<number> {
  return (await q.query<{ n: number }>(`select count(*)::int as n from selections where week_id = $1`, [weekId])).rows[0]!.n;
}

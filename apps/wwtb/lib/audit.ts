import type { Queryable } from './db/index.ts';

export interface AuditEvent {
  at: Date;
  actorId: number | null;
  kind: string;
  weekId?: number | null;
  topicId?: number | null;
  subjectMemberId?: number | null;
  detail: string;
}

export async function logEvent(q: Queryable, e: AuditEvent): Promise<void> {
  await q.query(
    `insert into events (at, actor_id, kind, week_id, topic_id, subject_member_id, detail)
     values ($1, $2, $3, $4, $5, $6, $7)`,
    [e.at, e.actorId, e.kind, e.weekId ?? null, e.topicId ?? null, e.subjectMemberId ?? null, e.detail],
  );
}

export interface EventRow {
  id: number;
  at: Date;
  kind: string;
  detail: string;
  actor_name: string | null;
}

export async function listEvents(q: Queryable, limit: number, offset = 0): Promise<EventRow[]> {
  const r = await q.query<EventRow>(
    `select e.id, e.at, e.kind, e.detail, m.display_name as actor_name
       from events e left join members m on m.id = e.actor_id
      order by e.at desc, e.id desc
      limit $1 offset $2`,
    [limit, offset],
  );
  return r.rows;
}

export async function countEvents(q: Queryable): Promise<number> {
  const r = await q.query<{ n: number }>('select count(*)::int as n from events');
  return r.rows[0]?.n ?? 0;
}

/** “Title” with curly quotes, trimmed for the log. */
export function quote(title: string): string {
  const t = title.length > 80 ? `${title.slice(0, 79)}…` : title;
  return `“${t}”`;
}

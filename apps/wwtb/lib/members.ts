import type { Db, Queryable } from './db/index.ts';
import { logEvent } from './audit.ts';
import { isPlausibleEmail, memberColumns, normalizeEmail, revokeMemberSessions, type Member } from './auth.ts';
import { generateCode, hashCode, normalizeCode } from './codes.ts';

export const HUES = [330, 198, 262, 158, 24, 290, 120, 210];

export class MemberError extends Error {}

export async function listMembers(q: Queryable): Promise<Member[]> {
  const r = await q.query<Member>(
    `select ${memberColumns()} from members order by (role = 'admin') desc, active desc, created_at, id`,
  );
  return r.rows;
}

export async function getMember(q: Queryable, id: number): Promise<Member | null> {
  return (await q.query<Member>(`select ${memberColumns()} from members where id = $1`, [id])).rows[0] ?? null;
}

function cleanName(name: string): string {
  const n = name.replace(/\s+/g, ' ').trim();
  if (!n) throw new MemberError('Add a name.');
  if (n.length > 60) throw new MemberError('Names can be up to 60 characters.');
  return n;
}

function cleanEmail(email: string): string | null {
  const e = normalizeEmail(email);
  if (!e) return null;
  if (!isPlausibleEmail(e)) throw new MemberError('That email does not look right.');
  return e;
}

async function assertEmailFree(q: Queryable, email: string | null, exceptId: number | null) {
  if (!email) return;
  const r = await q.query(`select 1 from members where email = $1 and id <> coalesce($2::int, -1)`, [email, exceptId]);
  if (r.rowCount) throw new MemberError('Another member already uses that email.');
}

export async function addMember(
  db: Db,
  input: { adminId: number | null; name: string; email: string; note?: string; role?: 'admin' | 'member'; hue?: number; now: Date },
): Promise<number> {
  const name = cleanName(input.name);
  const email = cleanEmail(input.email);
  const note = input.note?.trim().slice(0, 120) || null;
  return db.tx(async (q) => {
    await assertEmailFree(q, email, null);
    const count = (await q.query<{ n: number }>('select count(*)::int as n from members')).rows[0]!.n;
    const r = await q.query<{ id: number }>(
      `insert into members (display_name, email, role, note, hue, created_at) values ($1, $2, $3, $4, $5, $6) returning id`,
      [name, email, input.role ?? 'member', note, input.hue ?? HUES[count % HUES.length], input.now],
    );
    const id = r.rows[0]!.id;
    await logEvent(q, { at: input.now, actorId: input.adminId, kind: 'member_added', subjectMemberId: id, detail: `Added ${name} to the roster` });
    return id;
  });
}

/**
 * Admin: edit a member's name, email and note. Changing the email signs them out, since their
 * sign-in identity changed.
 */
export async function updateMember(
  db: Db,
  input: { adminId: number; memberId: number; name: string; email: string; note: string; now: Date },
): Promise<void> {
  const name = cleanName(input.name);
  const email = cleanEmail(input.email);
  const note = input.note.trim().slice(0, 120) || null;
  await db.tx(async (q) => {
    const cur = (await q.query<{ display_name: string; email: string | null }>(`select display_name, email from members where id = $1 for update`, [input.memberId])).rows[0];
    if (!cur) throw new MemberError('Member not found.');
    await assertEmailFree(q, email, input.memberId);
    await q.query(`update members set display_name = $2, email = $3, note = $4 where id = $1`, [input.memberId, name, email, note]);
    const changes: string[] = [];
    if (cur.display_name !== name) changes.push(`renamed ${cur.display_name} to ${name}`);
    if (cur.email !== email) {
      changes.push(email ? `${cur.email ? 'changed' : 'added'} ${name}’s email` : `removed ${name}’s email`);
      if (cur.email) await revokeMemberSessions(q, input.memberId, input.now);
    }
    if (changes.length) {
      const text = changes.join(', ');
      await logEvent(q, {
        at: input.now,
        actorId: input.adminId,
        kind: 'member_edited',
        subjectMemberId: input.memberId,
        detail: text.charAt(0).toUpperCase() + text.slice(1),
      });
    }
  });
}

export async function setMemberActive(
  db: Db,
  input: { adminId: number; memberId: number; active: boolean; now: Date },
): Promise<void> {
  if (input.adminId === input.memberId && !input.active) throw new MemberError('You cannot deactivate yourself.');
  await db.tx(async (q) => {
    const m = (await q.query<{ display_name: string }>(`select display_name from members where id = $1 for update`, [input.memberId])).rows[0];
    if (!m) throw new MemberError('Member not found.');
    await q.query(`update members set active = $2 where id = $1`, [input.memberId, input.active]);
    if (!input.active) await revokeMemberSessions(q, input.memberId, input.now);
    await logEvent(q, {
      at: input.now,
      actorId: input.adminId,
      kind: input.active ? 'member_reactivated' : 'member_deactivated',
      subjectMemberId: input.memberId,
      detail: `${input.active ? 'Reactivated' : 'Deactivated'} ${m.display_name}`,
    });
  });
}

/**
 * Generates (or rotates) a member's access code. Stores only the keyed hash, revokes every session
 * the member has, and returns the plain code so the admin can see it once.
 */
export async function issueCode(
  db: Db,
  input: { adminId: number | null; memberId: number; now: Date; pepper: string },
): Promise<{ code: string; name: string; rotated: boolean }> {
  return db.tx(async (q) => {
    const m = (
      await q.query<{ display_name: string; email: string | null; active: boolean; code_hash: string | null }>(
        `select display_name, email, active, code_hash from members where id = $1 for update`,
        [input.memberId],
      )
    ).rows[0];
    if (!m) throw new MemberError('Member not found.');
    if (!m.active) throw new MemberError('Reactivate this member first.');
    if (!m.email) throw new MemberError('Add an email for this member first.');
    const code = generateCode();
    const hash = hashCode(normalizeCode(code)!, input.pepper);
    await q.query(`update members set code_hash = $2, code_issued_at = $3 where id = $1`, [input.memberId, hash, input.now]);
    await revokeMemberSessions(q, input.memberId, input.now);
    const rotated = m.code_hash !== null;
    await logEvent(q, {
      at: input.now,
      actorId: input.adminId,
      kind: rotated ? 'code_rotated' : 'code_generated',
      subjectMemberId: input.memberId,
      detail: `${rotated ? 'Rotated' : 'Generated'} ${m.display_name}’s code`,
    });
    return { code, name: m.display_name, rotated };
  });
}

import type { Db, Queryable } from './db/index.ts';
import { hashCode, keyedHash, newSessionToken, normalizeCode, safeEqualHex } from './codes.ts';
import {
  MSG,
  SESSION_DAYS,
  THROTTLE_EMAIL_MAX,
  THROTTLE_EMAIL_WINDOW_MS,
  THROTTLE_IP_MAX,
  THROTTLE_IP_WINDOW_MS,
} from './config.ts';

export interface Secrets {
  pepper: string;
  sessionSecret: string;
}

export function secretsFromEnv(): Secrets {
  const pepper = process.env.CODE_PEPPER ?? '';
  const sessionSecret = process.env.SESSION_SECRET ?? '';
  if (pepper.length < 32 || sessionSecret.length < 32) {
    throw new Error('CODE_PEPPER and SESSION_SECRET must be set (at least 32 characters each)');
  }
  return { pepper, sessionSecret };
}

export interface Member {
  id: number;
  display_name: string;
  email: string | null;
  role: 'admin' | 'member';
  note: string | null;
  hue: number | null;
  active: boolean;
  has_code: boolean;
  code_issued_at: Date | null;
}

/** Member columns for selects; `alias` prefixes each column (e.g. "m."). Never selects the hash. */
export function memberColumns(alias = ''): string {
  const a = alias;
  return `${a}id, ${a}display_name, ${a}email, ${a}role, ${a}note, ${a}hue, ${a}active,
    (${a}code_hash is not null) as has_code, ${a}code_issued_at`;
}

export function normalizeEmail(input: string): string {
  return input.trim().toLowerCase();
}

export function isPlausibleEmail(email: string): boolean {
  return email.length >= 3 && email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export type SignInResult =
  | { ok: true; token: string; memberId: number }
  | { ok: false; message: string; throttled: boolean };

const DUMMY_HASH = '0'.repeat(64);

/**
 * Checks an email and code against the roster. A wrong email and a wrong code give the identical
 * message; after too many failures for an email (or from an IP) every try is refused for a while,
 * with the same message plus a wait notice, whether or not the email exists.
 */
export async function signIn(
  db: Db,
  input: { email: string; code: string; ip: string; now: Date },
  secrets: Secrets,
): Promise<SignInResult> {
  const email = normalizeEmail(input.email);
  const emailKey = keyedHash(secrets.sessionSecret, 'throttle-email', email);
  const ipKey = keyedHash(secrets.sessionSecret, 'throttle-ip', input.ip || 'unknown');
  const now = input.now;

  const counts = await db.query<{ email_fails: number; ip_fails: number }>(
    `select
       (select count(*)::int from sign_in_attempts where email_key = $1 and not ok and at > $2) as email_fails,
       (select count(*)::int from sign_in_attempts where ip_key = $3 and not ok and at > $4) as ip_fails`,
    [
      emailKey,
      new Date(now.getTime() - THROTTLE_EMAIL_WINDOW_MS),
      ipKey,
      new Date(now.getTime() - THROTTLE_IP_WINDOW_MS),
    ],
  );
  const c = counts.rows[0]!;
  if (c.email_fails >= THROTTLE_EMAIL_MAX || c.ip_fails >= THROTTLE_IP_MAX) {
    return { ok: false, message: MSG.badSignIn, throttled: true };
  }

  const normalized = normalizeCode(input.code);
  const row = (
    await db.query<{ id: number; code_hash: string | null }>(
      `select id, code_hash from members where email = $1 and active and code_hash is not null`,
      [email],
    )
  ).rows[0];
  const submitted = hashCode(normalized ?? `invalid:${input.code}`, secrets.pepper);
  const match = safeEqualHex(submitted, row?.code_hash ?? DUMMY_HASH) && !!row && !!normalized;

  if (!match) {
    await db.query(`insert into sign_in_attempts (at, email_key, ip_key, ok) values ($1, $2, $3, false)`, [
      now,
      emailKey,
      ipKey,
    ]);
    return { ok: false, message: MSG.badSignIn, throttled: false };
  }

  const token = newSessionToken();
  await db.tx(async (q) => {
    await q.query(`delete from sign_in_attempts where email_key = $1 and not ok`, [emailKey]);
    await q.query(`insert into sign_in_attempts (at, email_key, ip_key, ok) values ($1, $2, $3, true)`, [
      now,
      emailKey,
      ipKey,
    ]);
    await q.query(
      `insert into sessions (token_hash, member_id, created_at, last_seen_at, expires_at)
       values ($1, $2, $3, $3, $4)`,
      [tokenHash(token, secrets), row!.id, now, addDays(now, SESSION_DAYS)],
    );
  });
  return { ok: true, token, memberId: row!.id };
}

export function tokenHash(token: string, secrets: Secrets): string {
  return keyedHash(secrets.sessionSecret, 'session', token);
}

function addDays(d: Date, n: number): Date {
  return new Date(d.getTime() + n * 86_400_000);
}

/**
 * The member a session token belongs to, or null if the token is unknown, expired, revoked or the
 * member is inactive. Slides the expiry forward (at most once an hour per session).
 */
export async function memberForToken(
  db: Db,
  token: string | undefined,
  now: Date,
  secrets: Secrets,
): Promise<(Member & { session_id: number }) | null> {
  if (!token || token.length > 200) return null;
  const r = await db.query<Member & { session_id: number; last_seen_at: Date }>(
    `select s.id as session_id, s.last_seen_at, ${memberColumns('m.')}
       from sessions s join members m on m.id = s.member_id
      where s.token_hash = $1 and s.revoked_at is null and s.expires_at > $2 and m.active`,
    [tokenHash(token, secrets), now],
  );
  const row = r.rows[0];
  if (!row) return null;
  if (now.getTime() - new Date(row.last_seen_at).getTime() > 3_600_000) {
    await db.query(`update sessions set last_seen_at = $2, expires_at = $3 where id = $1`, [
      row.session_id,
      now,
      addDays(now, SESSION_DAYS),
    ]);
  }
  const { last_seen_at: _ignored, ...member } = row;
  void _ignored;
  return member;
}

export async function revokeSession(db: Queryable, sessionId: number, now: Date): Promise<void> {
  await db.query(`update sessions set revoked_at = $2 where id = $1 and revoked_at is null`, [sessionId, now]);
}

export async function revokeMemberSessions(q: Queryable, memberId: number, now: Date): Promise<number> {
  const r = await q.query(`update sessions set revoked_at = $2 where member_id = $1 and revoked_at is null`, [
    memberId,
    now,
  ]);
  return r.rowCount;
}

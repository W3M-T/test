import { openPglite, type Db } from '../lib/db/index.ts';
import { addMember, issueCode } from '../lib/members.ts';
import type { Secrets } from '../lib/auth.ts';
import { zonedToUtc } from '../lib/time.ts';

export const TZ = 'America/Chicago';
export const secrets: Secrets = {
  pepper: 'test-pepper-0123456789abcdef0123456789abcdef',
  sessionSecret: 'test-session-secret-0123456789abcdef01234567',
};

export async function freshDb(): Promise<Db> {
  return openPglite();
}

/** Central wall-clock time to a UTC Date. */
export function ct(date: string, time = '00:00:00'): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [h, mi, s] = time.split(':').map(Number) as [number, number, number];
  return zonedToUtc({ y, m, d }, h, mi, s ?? 0, TZ);
}

export async function makeMember(db: Db, name: string, opts: { admin?: boolean; email?: string | null; now?: Date } = {}) {
  const now = opts.now ?? new Date('2026-12-01T12:00:00Z');
  const email = opts.email === null ? '' : (opts.email ?? `${name.toLowerCase().replace(/\W/g, '')}@example.com`);
  const id = await addMember(db, { adminId: null, name, email, role: opts.admin ? 'admin' : 'member', now });
  let code: string | null = null;
  if (email) code = (await issueCode(db, { adminId: null, memberId: id, now, pepper: secrets.pepper })).code;
  return { id, email, code };
}

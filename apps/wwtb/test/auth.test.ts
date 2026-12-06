// Acceptance checks 2 (uniform error, throttling) and 9 (rotating a code signs that person out on
// every device), plus code format and storage.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Db } from '../lib/db/index.ts';
import { MSG } from '../lib/config.ts';
import { memberForToken, signIn } from '../lib/auth.ts';
import { CODE_ALPHABET, generateCode, hashCode, normalizeCode } from '../lib/codes.ts';
import { issueCode, setMemberActive, updateMember } from '../lib/members.ts';
import { freshDb, makeMember, secrets } from './helpers.ts';

let db: Db;
beforeEach(async () => {
  db = await freshDb();
});
afterEach(async () => {
  await db.close();
});

const T0 = new Date('2026-12-08T15:00:00Z');
const at = (min: number) => new Date(T0.getTime() + min * 60_000);

describe('access codes', () => {
  it('are 10 Crockford base32 characters shown as XXXXX-XXXXX', () => {
    for (let i = 0; i < 200; i++) {
      const c = generateCode();
      expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}-[0-9A-HJKMNP-TV-Z]{5}$/);
      expect(c).not.toMatch(/[ILOU]/);
    }
    expect(CODE_ALPHABET).toHaveLength(32);
  });

  it('normalize what people type', () => {
    expect(normalizeCode('k7q2m-9xd4r')).toBe('K7Q2M9XD4R');
    expect(normalizeCode(' K7Q2M 9XD4R ')).toBe('K7Q2M9XD4R');
    expect(normalizeCode('o7q2m-9xd4l')).toBe('07Q2M9XD41');
    expect(normalizeCode('K7Q2M-9XD4')).toBeNull();
    expect(normalizeCode('K7Q2M-9XD4U')).toBeNull();
  });

  it('only a keyed hash is stored', async () => {
    const m = await makeMember(db, 'Jason');
    const row = (await db.query<{ code_hash: string }>('select code_hash from members where id = $1', [m.id])).rows[0]!;
    expect(row.code_hash).toBe(hashCode(normalizeCode(m.code!)!, secrets.pepper));
    expect(row.code_hash).not.toContain(m.code!.replace('-', ''));
    expect(hashCode('K7Q2M9XD4R', 'another-pepper-another-pepper-another!!')).not.toBe(hashCode('K7Q2M9XD4R', secrets.pepper));
  });
});

describe('sign-in', () => {
  it('works with matching email and code (case and dashes ignored)', async () => {
    const m = await makeMember(db, 'Jason');
    const r = await signIn(db, { email: ' JASON@example.com ', code: m.code!.toLowerCase().replace('-', ' '), ip: '1.2.3.4', now: T0 }, secrets);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await memberForToken(db, r.token, T0, secrets))?.display_name).toBe('Jason');
    // The token itself is not stored, only its hash.
    const stored = (await db.query<{ token_hash: string }>('select token_hash from sessions')).rows[0]!.token_hash;
    expect(stored).not.toBe(r.token);
  });

  it('a wrong email and a wrong code give the identical message', async () => {
    const m = await makeMember(db, 'Jason');
    await makeMember(db, 'Jayce');
    const wrongEmail = await signIn(db, { email: 'nobody@example.com', code: m.code!, ip: '1.1.1.1', now: T0 }, secrets);
    const wrongCode = await signIn(db, { email: 'jason@example.com', code: 'AAAAA-AAAAA', ip: '1.1.1.2', now: T0 }, secrets);
    const otherPersonsCode = await signIn(db, { email: 'jayce@example.com', code: m.code!, ip: '1.1.1.3', now: T0 }, secrets);
    const malformed = await signIn(db, { email: 'jason@example.com', code: 'nope', ip: '1.1.1.4', now: T0 }, secrets);
    for (const r of [wrongEmail, wrongCode, otherPersonsCode, malformed]) {
      expect(r).toEqual({ ok: false, message: MSG.badSignIn, throttled: false });
    }
    expect(MSG.badSignIn).toBe("That email and code don't match. Check both and try again.");
  });

  it('a member with no code, or deactivated, cannot sign in', async () => {
    const jay = await makeMember(db, 'Jay J', { email: 'jayj@example.com' });
    await db.query('update members set code_hash = null where id = $1', [jay.id]);
    expect((await signIn(db, { email: 'jayj@example.com', code: jay.code!, ip: '1.1.1.1', now: T0 }, secrets)).ok).toBe(false);

    const admin = await makeMember(db, 'Jonathan', { admin: true });
    const darris = await makeMember(db, 'Darris');
    const s = await signIn(db, { email: 'darris@example.com', code: darris.code!, ip: '1.1.1.1', now: T0 }, secrets);
    if (!s.ok) throw new Error('sign-in failed');
    await setMemberActive(db, { adminId: admin.id, memberId: darris.id, active: false, now: at(1) });
    expect(await memberForToken(db, s.token, at(2), secrets)).toBeNull();
    expect((await signIn(db, { email: 'darris@example.com', code: darris.code!, ip: '1.1.1.1', now: at(3) }, secrets)).ok).toBe(false);
  });

  it('the sixth failed try for an email in 15 minutes is refused, even with the right code', async () => {
    const m = await makeMember(db, 'Jason');
    for (let i = 0; i < 5; i++) {
      const r = await signIn(db, { email: 'jason@example.com', code: 'AAAAA-AAAAA', ip: `10.0.0.${i}`, now: at(i) }, secrets);
      expect(r).toMatchObject({ ok: false, throttled: false });
    }
    const sixth = await signIn(db, { email: 'jason@example.com', code: m.code!, ip: '10.0.0.99', now: at(5) }, secrets);
    expect(sixth).toEqual({ ok: false, message: MSG.badSignIn, throttled: true });
    // Same response for an email that does not exist: the cooldown leaks nothing.
    for (let i = 0; i < 5; i++) await signIn(db, { email: 'ghost@example.com', code: 'AAAAA-AAAAA', ip: `10.1.0.${i}`, now: at(i) }, secrets);
    expect(await signIn(db, { email: 'ghost@example.com', code: 'AAAAA-AAAAA', ip: '10.1.0.99', now: at(5) }, secrets)).toEqual(sixth);
    // After the window passes (15 minutes after the first failures), the right code works again.
    expect((await signIn(db, { email: 'jason@example.com', code: m.code!, ip: '10.0.0.99', now: at(19) }, secrets)).ok).toBe(true);
  });

  it('20 failures from one IP in an hour block that IP', async () => {
    const m = await makeMember(db, 'Jason');
    for (let i = 0; i < 20; i++) {
      await signIn(db, { email: `guess${i}@example.com`, code: 'AAAAA-AAAAA', ip: '203.0.113.9', now: at(i * 2) }, secrets);
    }
    const r = await signIn(db, { email: 'jason@example.com', code: m.code!, ip: '203.0.113.9', now: at(41) }, secrets);
    expect(r).toMatchObject({ ok: false, throttled: true });
    expect((await signIn(db, { email: 'jason@example.com', code: m.code!, ip: '198.51.100.1', now: at(41) }, secrets)).ok).toBe(true);
  });
});

describe('sessions', () => {
  it('rotating a code signs that person out on every device, and only that person', async () => {
    const admin = await makeMember(db, 'Jonathan', { admin: true });
    const jason = await makeMember(db, 'Jason');
    const jayce = await makeMember(db, 'Jayce');
    const phone = await signIn(db, { email: 'jason@example.com', code: jason.code!, ip: '1.1.1.1', now: T0 }, secrets);
    const laptop = await signIn(db, { email: 'jason@example.com', code: jason.code!, ip: '1.1.1.2', now: T0 }, secrets);
    const other = await signIn(db, { email: 'jayce@example.com', code: jayce.code!, ip: '1.1.1.3', now: T0 }, secrets);
    if (!phone.ok || !laptop.ok || !other.ok) throw new Error('sign-in failed');

    const { code: newCode } = await issueCode(db, { adminId: admin.id, memberId: jason.id, now: at(1), pepper: secrets.pepper });
    expect(await memberForToken(db, phone.token, at(2), secrets)).toBeNull();
    expect(await memberForToken(db, laptop.token, at(2), secrets)).toBeNull();
    expect((await memberForToken(db, other.token, at(2), secrets))?.display_name).toBe('Jayce');
    // The old code no longer works; the new one does.
    expect((await signIn(db, { email: 'jason@example.com', code: jason.code!, ip: '1.1.1.1', now: at(3) }, secrets)).ok).toBe(false);
    expect((await signIn(db, { email: 'jason@example.com', code: newCode, ip: '1.1.1.1', now: at(3) }, secrets)).ok).toBe(true);
  });

  it('expire after 30 days of no use and slide while in use', async () => {
    const m = await makeMember(db, 'Jason');
    const s = await signIn(db, { email: 'jason@example.com', code: m.code!, ip: '1.1.1.1', now: T0 }, secrets);
    if (!s.ok) throw new Error('sign-in failed');
    const day = 86_400_000;
    expect(await memberForToken(db, s.token, new Date(T0.getTime() + 20 * day), secrets)).not.toBeNull();
    // Used on day 20, so it is still valid on day 45.
    expect(await memberForToken(db, s.token, new Date(T0.getTime() + 45 * day), secrets)).not.toBeNull();
    expect(await memberForToken(db, s.token, new Date(T0.getTime() + 80 * day), secrets)).toBeNull();
  });

  it('changing a member email signs them out', async () => {
    const admin = await makeMember(db, 'Jonathan', { admin: true });
    const m = await makeMember(db, 'Jason');
    const s = await signIn(db, { email: 'jason@example.com', code: m.code!, ip: '1.1.1.1', now: T0 }, secrets);
    if (!s.ok) throw new Error('sign-in failed');
    await updateMember(db, { adminId: admin.id, memberId: m.id, name: 'Jason', email: 'jason2@example.com', note: '', now: at(1) });
    expect(await memberForToken(db, s.token, at(2), secrets)).toBeNull();
  });

  it('an admin can add an email to a member who had none, then generate a code', async () => {
    const admin = await makeMember(db, 'Jonathan', { admin: true });
    const jay = await makeMember(db, 'Jay J', { email: null });
    await expect(issueCode(db, { adminId: admin.id, memberId: jay.id, now: T0, pepper: secrets.pepper })).rejects.toThrow(/email/);
    await updateMember(db, { adminId: admin.id, memberId: jay.id, name: 'Jay J', email: 'JayJ@Example.com', note: '', now: T0 });
    const { code } = await issueCode(db, { adminId: admin.id, memberId: jay.id, now: T0, pepper: secrets.pepper });
    expect((await signIn(db, { email: 'jayj@example.com', code, ip: '1.1.1.1', now: at(1) }, secrets)).ok).toBe(true);
    await expect(
      updateMember(db, { adminId: admin.id, memberId: jay.id, name: 'Jay J', email: 'jonathan@example.com', note: '', now: T0 }),
    ).rejects.toThrow(/already/);
  });
});

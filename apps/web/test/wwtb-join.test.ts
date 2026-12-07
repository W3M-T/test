import { describe, expect, it } from 'vitest';
import { wwtbJoin, type WwtbJoinDeps } from '@/lib/wwtb/join';

function fakeDeps(over: Partial<WwtbJoinDeps> = {}) {
  const calls: string[] = [];
  const codes: Record<string, string> = { 'ABCD-EFGH': 'Jason' };
  const users: Record<string, { userId: string; confirmed: boolean; handle: string | null }> = {
    'taken@example.com': { userId: 'u-old', confirmed: true, handle: 'someone' },
    'pending@example.com': { userId: 'u-pending', confirmed: false, handle: 'pend' },
  };
  const d: WwtbJoinDeps = {
    hash: (v) => `h(${v})`,
    allow: async () => true,
    peekCode: async (c) => codes[c.toUpperCase()] ?? null,
    accountStatus: async (e) => users[e] ?? null,
    checkHandle: async (h) => (h === 'jason' ? { handle: h, available: false, reason: 'That username is taken.', suggestions: ['jason.wwtb'] } : { handle: h, available: true, reason: null, suggestions: [] }),
    createConfirmedUser: async (p) => {
      calls.push(`create:${p.email}:${p.handle}${p.password ? '' : ':no-password'}`);
      return { ok: true, userId: 'u-new' };
    },
    redeem: async (uid, c) => {
      calls.push(`redeem:${uid}:${c}`);
      return codes[c] ? { ok: true, name: codes[c] } : { ok: false, error: 'used' };
    },
    deleteUser: async (uid) => {
      calls.push(`delete:${uid}`);
    },
    verifyGoogleToken: async (t) => (t.startsWith('google:') ? { email: t.slice(7) } : null),
    ...over,
  };
  return { d, calls };
}

const join = { step: 'join', code: 'ABCD-EFGH', email: 'New@Example.com', password: 'longenough1', handle: 'jason.d' };

describe('WWTB join with a team code', () => {
  it('check: names the person and suggests a free username, without using the code', async () => {
    const { d, calls } = fakeDeps();
    const r = await wwtbJoin({ step: 'check', code: 'abcd-efgh' }, '1.2.3.4', d);
    expect(r.body).toEqual({ ok: true, name: 'Jason', handle: 'jason.wwtb' });
    expect(calls).toEqual([]);
  });

  it('check: a wrong code is refused, and checks are throttled', async () => {
    expect((await wwtbJoin({ step: 'check', code: 'nope' }, null, fakeDeps().d)).body).toMatchObject({ ok: false, code: 'bad_code' });
    expect((await wwtbJoin({ step: 'check', code: 'ABCD-EFGH' }, null, fakeDeps({ allow: async () => false }).d)).status).toBe(429);
  });

  it('join: creates a confirmed account and links it, with no email step', async () => {
    const { d, calls } = fakeDeps();
    const r = await wwtbJoin(join, '1.2.3.4', d);
    expect(r.body).toEqual({ ok: true, name: 'Jason' });
    expect(calls).toEqual(['create:new@example.com:jason.d', 'redeem:u-new:ABCD-EFGH']);
  });

  it('join: an email that already has a Poddn account signs in instead', async () => {
    const { d, calls } = fakeDeps();
    const r = await wwtbJoin({ ...join, email: 'taken@example.com' }, null, d);
    expect(r.status).toBe(409);
    expect(r.body.error).toContain('Sign in with it, then enter your code');
    expect(calls).toEqual([]);
  });

  it('join: a never-confirmed sign-up for the email is replaced', async () => {
    const { d, calls } = fakeDeps();
    expect((await wwtbJoin({ ...join, email: 'pending@example.com' }, null, d)).body.ok).toBe(true);
    expect(calls[0]).toBe('delete:u-pending');
  });

  it('join: a bad code, taken username or weak password creates nothing', async () => {
    for (const bad of [{ code: 'WXYZ-WXYZ' }, { handle: 'jason' }, { password: 'short' }, { email: 'not-an-email' }]) {
      const { d, calls } = fakeDeps();
      const r = await wwtbJoin({ ...join, ...bad }, null, d);
      expect(r.body.ok).toBe(false);
      expect(calls).toEqual([]);
    }
  });

  it('join: if the code was used a moment ago, the new account is removed again', async () => {
    const { d, calls } = fakeDeps({ redeem: async () => ({ ok: false, error: 'That code doesn’t work.' }) });
    const r = await wwtbJoin(join, null, d);
    expect(r.body).toMatchObject({ ok: false, field: 'code' });
    expect(calls).toEqual(['create:new@example.com:jason.d', 'delete:u-new']);
  });

  it('join: throttled per email and IP', async () => {
    const seen: string[] = [];
    const { d } = fakeDeps({ allow: async (_k, key, ip) => { seen.push(`${key}|${ip}`); return false; } });
    expect((await wwtbJoin(join, '9.9.9.9', d)).status).toBe(429);
    expect(seen).toEqual(['h(wwtb-join:new@example.com)|h(ip:9.9.9.9)']);
  });

  it('google (WWTB sign-in card): only an existing, confirmed Poddn account may continue', async () => {
    const { d, calls } = fakeDeps();
    expect((await wwtbJoin({ step: 'google', idToken: 'google:taken@example.com' }, null, d)).body).toEqual({ ok: true });
    const none = await wwtbJoin({ step: 'google', idToken: 'google:nobody@example.com' }, null, d);
    expect(none.body).toMatchObject({ ok: false, code: 'no_account' });
    expect(none.body.error).toContain('Join here');
    expect((await wwtbJoin({ step: 'google', idToken: 'google:pending@example.com' }, null, d)).body.ok).toBe(false); // never confirmed
    expect((await wwtbJoin({ step: 'google', idToken: 'forged' }, null, d)).body.ok).toBe(false);
    expect((await wwtbJoin({ step: 'google', idToken: 'google:taken@example.com' }, null, fakeDeps({ allow: async () => false }).d)).status).toBe(429);
    expect(calls).toEqual([]); // this step only reads
  });

  it('join-google: a verified Google login plus a good code creates the account with the typed username, no password', async () => {
    const { d, calls } = fakeDeps();
    const r = await wwtbJoin({ step: 'join-google', code: 'ABCD-EFGH', idToken: 'google:new@example.com', handle: 'Jay.D' }, null, d);
    expect(r.body).toEqual({ ok: true, name: 'Jason' });
    expect(calls).toEqual(['create:new@example.com:jay.d:no-password', 'redeem:u-new:ABCD-EFGH']);
  });

  it('join-google: refuses a bad token or code, an existing account, a taken username; removes the account if linking fails', async () => {
    const base = { step: 'join-google', code: 'ABCD-EFGH', idToken: 'google:new@example.com', handle: 'jay.d' };
    for (const bad of [{ idToken: 'forged' }, { code: 'WXYZ-WXYZ' }, { idToken: 'google:taken@example.com' }, { handle: 'jason' }]) {
      const { d, calls } = fakeDeps();
      expect((await wwtbJoin({ ...base, ...bad }, null, d)).body.ok).toBe(false);
      expect(calls).toEqual([]);
    }
    const { d, calls } = fakeDeps({ redeem: async () => ({ ok: false, error: 'used' }) });
    expect((await wwtbJoin(base, null, d)).body).toMatchObject({ ok: false, field: 'code' });
    expect(calls).toEqual(['create:new@example.com:jay.d:no-password', 'delete:u-new']);
  });
});

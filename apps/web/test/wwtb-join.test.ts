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
      calls.push(`create-confirmed:${p.email}:${p.handle}`);
      return { ok: true, userId: 'u-new' };
    },
    createUnconfirmedUser: async (p) => {
      calls.push(`create-unconfirmed:${p.email}:${p.handle}`);
      return { ok: true, userId: 'u-new', otp: '123456', hashedToken: 'ht' };
    },
    send: async (m) => {
      calls.push(`email:${m.to}:${m.text.includes('123456') ? 'has-code' : 'no-code'}:${m.text.includes('https://wwtb.poddn.com/auth/callback') ? 'wwtb-link' : 'other-link'}`);
      return { ok: true, id: 'e1' };
    },
    wwtbOrigin: 'https://wwtb.poddn.com',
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

  it('join (email + password): an unconfirmed account and the 6-digit email code; the team code is not redeemed yet', async () => {
    const { d, calls } = fakeDeps();
    const r = await wwtbJoin(join, '1.2.3.4', d);
    expect(r.body).toEqual({ ok: true, verify: true, email: 'new@example.com' });
    expect(calls).toEqual(['create-unconfirmed:new@example.com:jason.d', 'email:new@example.com:has-code:wwtb-link']);
    expect(calls.some((c) => c.startsWith('redeem') || c.startsWith('create-confirmed'))).toBe(false);
  });

  it('join: an email that already has a Poddn account signs in instead', async () => {
    const { d, calls } = fakeDeps();
    const r = await wwtbJoin({ ...join, email: 'taken@example.com' }, null, d);
    expect(r.status).toBe(409);
    expect(r.body.error).toContain('Sign in with it, then enter your code');
    expect(calls).toEqual([]);
  });

  it('join: the same email joining again gets a new code (its never-confirmed sign-up is replaced)', async () => {
    const { d, calls } = fakeDeps();
    const r = await wwtbJoin({ ...join, email: 'pending@example.com' }, null, d);
    expect(r.body).toEqual({ ok: true, verify: true, email: 'pending@example.com' });
    expect(calls).toEqual(['delete:u-pending', 'create-unconfirmed:pending@example.com:jason.d', 'email:pending@example.com:has-code:wwtb-link']);
    expect(calls.some((c) => c.startsWith('redeem') || c.startsWith('create-confirmed'))).toBe(false);
  });

  it('join: joining again keeps the pending sign-up’s own username available to it', async () => {
    const { d, calls } = fakeDeps({ checkHandle: async () => ({ handle: 'pend', available: false, reason: 'That username is taken.', suggestions: [] }) });
    const r = await wwtbJoin({ ...join, email: 'pending@example.com', handle: 'pend' }, null, d);
    expect(r.body.ok).toBe(true);
    expect(calls[0]).toBe('delete:u-pending');
  });

  it('join: a bad request for a pending email leaves that sign-up alone', async () => {
    const { d, calls } = fakeDeps();
    expect((await wwtbJoin({ ...join, email: 'pending@example.com', code: 'WXYZ-WXYZ' }, null, d)).body.ok).toBe(false);
    expect((await wwtbJoin({ ...join, email: 'pending@example.com', handle: 'jason' }, null, d)).body.ok).toBe(false);
    expect(calls).toEqual([]);
  });

  it('join: a bad code, taken username, weak password or bad email creates nothing', async () => {
    for (const bad of [{ code: 'WXYZ-WXYZ' }, { handle: 'jason' }, { password: 'short' }, { email: 'not-an-email' }]) {
      const { d, calls } = fakeDeps();
      const r = await wwtbJoin({ ...join, ...bad }, null, d);
      expect(r.body.ok).toBe(false);
      expect(calls).toEqual([]);
    }
  });

  it('join: if the email can’t be sent, the account it just made is removed', async () => {
    const { d, calls } = fakeDeps({ send: async () => ({ ok: false, error: 'bounced' }) });
    expect((await wwtbJoin(join, null, d)).body).toMatchObject({ ok: false, code: 'send_failed' });
    expect(calls).toEqual(['create-unconfirmed:new@example.com:jason.d', 'delete:u-new']);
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
    expect(calls).toEqual(['create-confirmed:new@example.com:jay.d', 'redeem:u-new:ABCD-EFGH']);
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
    expect(calls).toEqual(['create-confirmed:new@example.com:jay.d', 'delete:u-new']);
  });

  it('join-google: a verified Google email may replace its own never-confirmed sign-up', async () => {
    const { d, calls } = fakeDeps();
    const r = await wwtbJoin({ step: 'join-google', code: 'ABCD-EFGH', idToken: 'google:pending@example.com', handle: 'jay.d' }, null, d);
    expect(r.body.ok).toBe(true);
    expect(calls).toEqual(['delete:u-pending', 'create-confirmed:pending@example.com:jay.d', 'redeem:u-new:ABCD-EFGH']);
  });
});

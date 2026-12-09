import { describe, expect, it, vi } from 'vitest';
import { forgotHref, passwordProblem, safeNext, signupHref } from '@/lib/auth';
import { BOT, emailLink, forgot, handleAvailability, loginWithHandle, signup, type AuthServerDeps } from '@/lib/auth-server/flows';
import { authPost } from '@/lib/auth-server/route';
import { resendSender } from '@/lib/email/send';
import { authEmail } from '@/lib/email/templates';

const SITE = 'https://www.poddn.com';

function fakeDeps(over: Partial<AuthServerDeps> = {}) {
  const sent: { to: string; subject: string; html: string; text: string }[] = [];
  const deleted: string[] = [];
  const d: AuthServerDeps = {
    siteUrl: SITE,
    send: vi.fn(async (m) => { sent.push(m); return { ok: true as const, id: 'em_1' }; }),
    hash: (v) => `h(${v})`,
    allow: vi.fn(async () => true),
    accountStatus: vi.fn(async () => null),
    checkHandle: vi.fn(async (h: string) => ({ handle: h, available: true, reason: null, suggestions: [] })),
    createUnconfirmedUser: vi.fn(async () => ({ ok: true as const, userId: 'u-new', otp: '123456', hashedToken: 'hash_abc' })),
    recoveryToken: vi.fn(async () => ({ otp: '654321', hashedToken: 'hash_rec' })),
    deleteUser: vi.fn(async (id: string) => { deleted.push(id); }),
    emailForHandle: vi.fn(async () => 'maya@example.com'),
    passwordSignIn: vi.fn(async () => ({ ok: true as const, session: { access_token: 'at', refresh_token: 'rt' } })),
    log: vi.fn(),
    ...over,
  };
  return { d, sent, deleted };
}

const good = { email: ' Maya@Example.com ', password: 'correct horse', handle: '@Maya', next: '/listen?tab=new' };

describe('signup', () => {
  it('creates an unconfirmed account and emails our own code + link (never Supabase’s mailer)', async () => {
    const { d, sent } = fakeDeps();
    const r = await signup(good, '1.2.3.4', d);
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(d.createUnconfirmedUser).toHaveBeenCalledWith({ email: 'maya@example.com', password: 'correct horse', handle: 'maya' });
    expect(d.allow).toHaveBeenCalledWith('signup', 'h(signup:maya@example.com)', 'h(ip:1.2.3.4)', 5, 20);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe('maya@example.com');
    expect(sent[0]!.subject).toContain('123456');
    expect(sent[0]!.html).toContain('123456');
    const link = emailLink(SITE, 'signup', 'hash_abc', '/listen?tab=new');
    expect(sent[0]!.html).toContain(link.replace(/&/g, '&amp;'));
    expect(sent[0]!.text).toContain(link);
    expect(link).toBe('https://www.poddn.com/auth/callback?token_hash=hash_abc&type=signup&next=%2Flisten%3Ftab%3Dnew');
    expect(link).not.toContain('localhost');
  });

  it('validates input before touching anything', async () => {
    const { d } = fakeDeps();
    expect((await signup({ ...good, email: 'nope' }, null, d)).body).toMatchObject({ ok: false, field: 'email' });
    expect((await signup({ ...good, password: 'short' }, null, d)).body).toMatchObject({ ok: false, field: 'password' });
    expect((await signup({ ...good, handle: 'admin' }, null, d)).body).toMatchObject({ ok: false, field: 'handle' });
    expect((await signup({ ...good, handle: 12 }, null, d)).status).toBe(400);
    expect(d.allow).not.toHaveBeenCalled();
    expect(d.createUnconfirmedUser).not.toHaveBeenCalled();
  });

  it('refuses an email that already has a confirmed account', async () => {
    const { d } = fakeDeps({ accountStatus: vi.fn(async () => ({ userId: 'u1', confirmed: true, handle: 'maya' })) });
    const r = await signup(good, null, d);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'exists' });
    expect(d.deleteUser).not.toHaveBeenCalled();
    expect(d.createUnconfirmedUser).not.toHaveBeenCalled();
  });

  it('replaces a pending (unconfirmed) sign-up, keeping its username available to the same person', async () => {
    const { d, deleted } = fakeDeps({ accountStatus: vi.fn(async () => ({ userId: 'u-old', confirmed: false, handle: 'maya' })) });
    const r = await signup(good, null, d);
    expect(r.status).toBe(200);
    expect(d.checkHandle).not.toHaveBeenCalled();
    expect(deleted).toEqual(['u-old']);
  });

  it('reports a taken username with suggestions', async () => {
    const { d } = fakeDeps({ checkHandle: vi.fn(async (h: string) => ({ handle: h, available: false, reason: 'That username is taken.', suggestions: ['maya.fm'] })) });
    const r = await signup(good, null, d);
    expect(r.status).toBe(409);
    expect(r.body).toMatchObject({ code: 'handle', field: 'handle', suggestions: ['maya.fm'] });
    expect(d.createUnconfirmedUser).not.toHaveBeenCalled();
  });

  it('rolls the account back when the email can’t be sent', async () => {
    const { d, deleted } = fakeDeps({ send: vi.fn(async () => ({ ok: false as const, error: 'resend 403: domain not verified' })) });
    const r = await signup(good, null, d);
    expect(r.status).toBe(502);
    expect(r.body).toMatchObject({ code: 'send_failed' });
    expect(deleted).toEqual(['u-new']);
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining('domain not verified'));
  });

  it('throttles, and says so when email isn’t configured', async () => {
    const limited = fakeDeps({ allow: vi.fn(async () => false) });
    expect((await signup(good, null, limited.d)).status).toBe(429);
    expect(limited.d.createUnconfirmedUser).not.toHaveBeenCalled();
    const noMail = fakeDeps({ send: null });
    expect((await signup(good, null, noMail.d))).toMatchObject({ status: 503, body: { code: 'not_configured' } });
  });

  it('never lets ?next= leave the site', async () => {
    const { d, sent } = fakeDeps();
    await signup({ ...good, next: 'https://evil.example' }, null, d);
    expect(sent[0]!.text).toMatch(/next=%2F(\s|$)/);
    expect(sent[0]!.text).not.toContain('evil');
  });
});

describe('signup bot check and housekeeping', () => {
  it('refuses a request the bot check flags: no account, no email, no throttle slot used', async () => {
    const { d, sent } = fakeDeps({ isBot: vi.fn(async () => true) });
    const r = await signup(good, '1.2.3.4', d);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ ok: false, code: 'bot', error: BOT });
    expect(d.allow).not.toHaveBeenCalled();
    expect(d.createUnconfirmedUser).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('lets a person through when the bot check says human', async () => {
    const { d, sent } = fakeDeps({ isBot: vi.fn(async () => false) });
    expect((await signup(good, null, d)).status).toBe(200);
    expect(sent).toHaveLength(1);
  });

  it('fails open if the bot checker itself breaks (logged), so sign-up never goes down with it', async () => {
    const { d, sent } = fakeDeps({ isBot: vi.fn(async () => { throw new Error('botid unreachable'); }) });
    expect((await signup(good, null, d)).status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(d.log).toHaveBeenCalledWith(expect.stringContaining('bot check failed'));
  });

  it('purges stale unconfirmed sign-ups on each sign-up, and a purge error never blocks it', async () => {
    const purge = vi.fn(async () => { throw new Error('db down'); });
    const { d, sent } = fakeDeps({ purgeStaleSignups: purge });
    expect((await signup(good, null, d)).status).toBe(200);
    expect(purge).toHaveBeenCalledTimes(1);
    expect(sent).toHaveLength(1);
    expect(d.log).toHaveBeenCalledWith('purge: db down');
  });

  it('doesn’t purge for a request that was throttled', async () => {
    const purge = vi.fn(async () => {});
    await signup(good, null, fakeDeps({ purgeStaleSignups: purge, allow: vi.fn(async () => false) }).d);
    expect(purge).not.toHaveBeenCalled();
  });
});

describe('forgot password', () => {
  it('emails a reset code + link for an existing account', async () => {
    const { d, sent } = fakeDeps({ accountStatus: vi.fn(async () => ({ userId: 'u1', confirmed: true, handle: 'maya' })) });
    const r = await forgot({ email: 'maya@example.com' }, null, d);
    expect(r).toEqual({ status: 200, body: { ok: true } });
    expect(sent[0]!.subject).toMatch(/654321.*password reset/);
    expect(sent[0]!.text).toContain('type=recovery');
  });

  it('answers the same for unknown emails (no account discovery) and sends nothing', async () => {
    const { d, sent } = fakeDeps();
    expect(await forgot({ email: 'ghost@example.com' }, null, d)).toEqual({ status: 200, body: { ok: true } });
    expect(sent).toHaveLength(0);
    expect(d.recoveryToken).not.toHaveBeenCalled();
  });

  it('sends nothing to a never-confirmed sign-up, and answers the same', async () => {
    const { d, sent } = fakeDeps({ accountStatus: vi.fn(async () => ({ userId: 'u1', confirmed: false, handle: 'zxqljdct' })) });
    expect(await forgot({ email: 'stranger@example.com' }, null, d)).toEqual({ status: 200, body: { ok: true } });
    expect(sent).toHaveLength(0);
    expect(d.recoveryToken).not.toHaveBeenCalled();
  });

  it('refuses a request the bot check flags, before anything is looked up or sent', async () => {
    const { d, sent } = fakeDeps({ isBot: vi.fn(async () => true), accountStatus: vi.fn(async () => ({ userId: 'u1', confirmed: true, handle: 'maya' })) });
    const r = await forgot({ email: 'maya@example.com' }, null, d);
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ ok: false, code: 'bot', error: BOT });
    expect(d.allow).not.toHaveBeenCalled();
    expect(sent).toHaveLength(0);
  });

  it('throttles and validates', async () => {
    expect((await forgot({ email: 'x' }, null, fakeDeps().d)).status).toBe(400);
    expect((await forgot({ email: 'a@b.co' }, null, fakeDeps({ allow: vi.fn(async () => false) }).d)).status).toBe(429);
  });
});

describe('username login', () => {
  it('resolves the username server-side and returns session tokens only', async () => {
    const { d } = fakeDeps();
    const r = await loginWithHandle({ handle: '@Maya', password: 'pw' }, '9.9.9.9', d);
    expect(r).toEqual({ status: 200, body: { ok: true, session: { access_token: 'at', refresh_token: 'rt' } } });
    expect(d.emailForHandle).toHaveBeenCalledWith('maya');
    expect(JSON.stringify(r.body)).not.toContain('maya@example.com');
  });

  it('gives the same answer for an unknown username and a wrong password', async () => {
    const unknown = await loginWithHandle({ handle: 'ghost', password: 'pw' }, null, fakeDeps({ emailForHandle: vi.fn(async () => null) }).d);
    const wrong = await loginWithHandle({ handle: 'maya', password: 'pw' }, null,
      fakeDeps({ passwordSignIn: vi.fn(async () => ({ ok: false as const, code: 'invalid' as const, message: 'Invalid login credentials' })) }).d);
    expect(unknown).toEqual(wrong);
    expect(unknown.status).toBe(401);
  });

  it('explains unconfirmed accounts and throttles guessing', async () => {
    const r = await loginWithHandle({ handle: 'maya', password: 'pw' }, null,
      fakeDeps({ passwordSignIn: vi.fn(async () => ({ ok: false as const, code: 'unconfirmed' as const, message: 'Email not confirmed' })) }).d);
    expect(r).toMatchObject({ status: 403, body: { code: 'unconfirmed' } });
    const limited = fakeDeps({ allow: vi.fn(async () => false) });
    expect((await loginWithHandle({ handle: 'maya', password: 'pw' }, null, limited.d)).status).toBe(429);
    expect(limited.d.emailForHandle).not.toHaveBeenCalled();
  });
});

describe('username availability', () => {
  it('checks format locally and availability on the server', async () => {
    const { d } = fakeDeps();
    expect((await handleAvailability('ab', d)).body.check).toMatchObject({ available: false });
    expect(d.checkHandle).not.toHaveBeenCalled();
    expect((await handleAvailability('@Maya', d)).body.check).toMatchObject({ handle: 'maya', available: true });
  });
});

describe('auth emails', () => {
  it('escapes everything it interpolates and uses the live site', () => {
    const m = authEmail('signup', { code: '123456', link: 'https://www.poddn.com/auth/callback?a=1&b="2"', siteUrl: SITE });
    expect(m.html).toContain('a=1&amp;b=&quot;2&quot;');
    expect(m.html).toContain('https://www.poddn.com/icon-192.png');
    expect(m.html).not.toMatch(/supabase/i);
    expect(m.text).toContain('Your code: 123456');
    expect(authEmail('recovery', { code: '1', link: SITE, siteUrl: SITE }).html).toContain('Reset your password');
  });

  it('sends through Resend’s API', async () => {
    process.env.RESEND_API_KEY = 're_test';
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ id: 'em_9' }), { status: 200 }));
    const send = resendSender(fetchMock as unknown as typeof fetch)!;
    expect(await send({ to: 'a@b.co', subject: 's', html: '<p>h</p>', text: 't' })).toEqual({ ok: true, id: 'em_9' });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.resend.com/emails');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_test');
    expect(JSON.parse(init.body as string)).toMatchObject({ from: 'Poddn <login@poddn.com>', to: ['a@b.co'], reply_to: 'support@poddn.com' });

    const failing = resendSender(vi.fn(async () => new Response(JSON.stringify({ message: 'domain not verified' }), { status: 403 })) as unknown as typeof fetch)!;
    expect(await failing({ to: 'a@b.co', subject: 's', html: '', text: '' })).toEqual({ ok: false, error: 'resend 403: domain not verified' });
    delete process.env.RESEND_API_KEY;
    expect(resendSender()).toBeNull();
  });
});

describe('/api/auth/* plumbing', () => {
  const req = (body: unknown, type = 'application/json') =>
    new Request('https://www.poddn.com/api/auth/signup', { method: 'POST', headers: { 'content-type': type }, body: typeof body === 'string' ? body : JSON.stringify(body) });

  it('accepts JSON only (no cross-site form posts)', async () => {
    const res = await authPost(req('email=a', 'application/x-www-form-urlencoded'), signup, fakeDeps().d);
    expect(res.status).toBe(415);
  });
  it('rejects bad bodies and reports a missing configuration', async () => {
    expect((await authPost(req('[1]'), signup, fakeDeps().d)).status).toBe(400);
    expect((await authPost(req(good), signup, null)).status).toBe(503);
  });
  it('never caches answers', async () => {
    const res = await authPost(req(good), signup, fakeDeps().d);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});

describe('auth helpers', () => {
  it('password rules', () => {
    expect(passwordProblem('1234567')).toMatch(/8/);
    expect(passwordProblem('        ')).toMatch(/spaces/);
    expect(passwordProblem('a'.repeat(73))).toMatch(/72/);
    expect(passwordProblem('good enough')).toBeNull();
  });
  it('never sends people back into an auth page after logging in', () => {
    for (const p of ['/signup', '/forgot-password', '/reset-password?next=/x', '/login#top']) expect(safeNext(p)).toBe('/');
    expect(safeNext('/signups-are-open')).toBe('/signups-are-open');
    expect(signupHref('/b/1')).toBe('/signup?next=%2Fb%2F1');
    expect(forgotHref(null)).toBe('/forgot-password');
  });
});

describe('login identifier', () => {
  it('treats @name as a username and name@host as an email', async () => {
    const { looksLikeEmail } = await import('@/lib/auth-client');
    expect(looksLikeEmail('@maya')).toBe(false);
    expect(looksLikeEmail('maya')).toBe(false);
    expect(looksLikeEmail(' maya@example.com ')).toBe(true);
  });
});

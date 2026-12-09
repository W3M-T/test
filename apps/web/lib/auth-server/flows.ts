/**
 * Server side of sign-up, password reset and username login. Supabase never emails anyone:
 * the admin API mints the code (generateLink) and we send our own email through Resend.
 * Everything external is injected, so these are unit-tested without a network.
 */
import { handleFormatProblem, normalizeHandle, type HandleCheck } from '@poddn/core';
import { EMAIL_RE, passwordProblem, safeNext } from '@/lib/auth';
import { authEmail } from '@/lib/email/templates';
import type { EmailSender } from '@/lib/email/send';

export interface MintedToken { otp: string; hashedToken: string }
export interface SessionTokens { access_token: string; refresh_token: string }
export type AttemptKind = 'signup' | 'recovery' | 'login';

export interface AuthServerDeps {
  siteUrl: string;
  /** Null when RESEND_API_KEY isn't set: sign-up and reset can't send their emails. */
  send: EmailSender | null;
  hash(value: string): string;
  allow(kind: AttemptKind, keyHash: string, ipHash: string | null, perKey: number, perIp: number): Promise<boolean>;
  accountStatus(email: string): Promise<{ userId: string; confirmed: boolean; handle: string | null } | null>;
  checkHandle(handle: string): Promise<HandleCheck | null>;
  createUnconfirmedUser(p: { email: string; password: string; handle: string }):
    Promise<({ ok: true; userId: string } & MintedToken) | { ok: false; code: 'exists' | 'weak_password' | 'error'; message: string }>;
  recoveryToken(email: string): Promise<MintedToken | null>;
  deleteUser(userId: string): Promise<void>;
  emailForHandle(handle: string): Promise<string | null>;
  passwordSignIn(email: string, password: string):
    Promise<{ ok: true; session: SessionTokens } | { ok: false; code: 'invalid' | 'unconfirmed' | 'error'; message: string }>;
  /**
   * The invisible bot check (Vercel BotID) on sign-up and reset: true only when the request was
   * judged automated. Absent means no check (tests, local dev).
   */
  isBot?(): Promise<boolean>;
  /** Deletes sign-ups never confirmed within a day (opportunistic housekeeping on each sign-up). */
  purgeStaleSignups?(): Promise<void>;
  log?(message: string): void;
}

export interface FlowResult { status: number; body: Record<string, unknown> }

const ok = (body: Record<string, unknown> = {}): FlowResult => ({ status: 200, body: { ok: true, ...body } });
const fail = (status: number, error: string, extra: Record<string, unknown> = {}): FlowResult => ({ status, body: { ok: false, error, ...extra } });

export const LIMITS = {
  signup: { perKey: 5, perIp: 20 },
  recovery: { perKey: 5, perIp: 20 },
  login: { perKey: 10, perIp: 60 },
} as const;

const TOO_MANY = 'Too many attempts. Wait a few minutes and try again.';
export const BOT = 'We couldn’t check that you’re a person. Refresh the page and try again.';
const NOT_CONFIGURED = 'Email isn’t set up on this deployment yet. Try again soon.';
const SEND_FAILED = 'We couldn’t send the email. Check the address, or try again in a few minutes.';
export const WRONG_LOGIN = 'Wrong username or password.';

function str(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

export function parseEmail(v: unknown): string | null {
  const e = str(v, 320).trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

/** The link in the email lands on /auth/callback, which verifies it and continues the flow. */
export function emailLink(siteUrl: string, type: 'signup' | 'recovery', hashedToken: string, next: string): string {
  const u = new URL('/auth/callback', siteUrl);
  u.searchParams.set('token_hash', hashedToken);
  u.searchParams.set('type', type);
  u.searchParams.set('next', next);
  return u.toString();
}

/** Bots fill in the sign-up and reset forms with strangers' emails to flood their inboxes. */
async function looksAutomated(d: AuthServerDeps): Promise<boolean> {
  if (!d.isBot) return false;
  try {
    return await d.isBot();
  } catch (e) {
    d.log?.(`bot check failed: ${(e as Error).message}`); // never lock everyone out over a checker outage
    return false;
  }
}

async function allowed(d: AuthServerDeps, kind: AttemptKind, key: string, ip: string | null): Promise<boolean> {
  return d.allow(kind, d.hash(`${kind}:${key}`), ip ? d.hash(`ip:${ip}`) : null, LIMITS[kind].perKey, LIMITS[kind].perIp);
}

/** POST /api/auth/signup {email, password, handle, next} → emails a confirmation code. */
export async function signup(input: Record<string, unknown>, ip: string | null, d: AuthServerDeps): Promise<FlowResult> {
  const email = parseEmail(input.email);
  if (!email) return fail(400, 'Enter a valid email address.', { field: 'email' });
  const password = str(input.password, 200);
  const pwProblem = passwordProblem(password);
  if (pwProblem) return fail(400, pwProblem, { field: 'password' });
  const handle = normalizeHandle(str(input.handle, 64));
  const handleProblem = handleFormatProblem(handle);
  if (handleProblem) return fail(400, handleProblem, { field: 'handle' });
  const next = safeNext(str(input.next, 1000) || null);
  if (!d.send) return fail(503, NOT_CONFIGURED, { code: 'not_configured' });
  if (await looksAutomated(d)) return fail(403, BOT, { code: 'bot' });

  if (!(await allowed(d, 'signup', email, ip))) return fail(429, TOO_MANY, { code: 'rate_limited' });
  // Awaited: a serverless function may be frozen as soon as it answers. One quick DELETE.
  await d.purgeStaleSignups?.().catch((e: Error) => d.log?.(`purge: ${e.message}`));

  const existing = await d.accountStatus(email);
  if (existing?.confirmed) {
    return fail(409, 'There’s already an account with that email. Log in, or reset your password.', { code: 'exists', field: 'email' });
  }
  // A pending (never confirmed) sign-up for this email is replaced, so its username is free to reuse.
  if (!(existing && existing.handle === handle)) {
    const check = await d.checkHandle(handle);
    if (!check) return fail(502, 'We couldn’t check that username. Try again.');
    if (!check.available) return fail(409, check.reason ?? 'That username is taken.', { code: 'handle', field: 'handle', suggestions: check.suggestions });
  }
  if (existing) await d.deleteUser(existing.userId);

  const created = await d.createUnconfirmedUser({ email, password, handle });
  if (!created.ok) {
    if (created.code === 'exists') return fail(409, 'There’s already an account with that email. Log in, or reset your password.', { code: 'exists', field: 'email' });
    if (created.code === 'weak_password') return fail(400, created.message || 'Choose a stronger password.', { field: 'password' });
    d.log?.(`signup: create failed: ${created.message}`);
    return fail(502, 'We couldn’t create your account. Try again.');
  }

  const mail = authEmail('signup', { code: created.otp, link: emailLink(d.siteUrl, 'signup', created.hashedToken, next), siteUrl: d.siteUrl });
  const sent = await d.send({ to: email, ...mail });
  if (!sent.ok) {
    d.log?.(`signup: ${sent.error}`);
    await d.deleteUser(created.userId);
    return fail(502, SEND_FAILED, { code: 'send_failed' });
  }
  return ok();
}

/**
 * POST /api/auth/forgot {email, next} → emails a reset code if the account exists. The answer
 * is the same either way, so this can't be used to find out who has an account.
 */
export async function forgot(input: Record<string, unknown>, ip: string | null, d: AuthServerDeps): Promise<FlowResult> {
  const email = parseEmail(input.email);
  if (!email) return fail(400, 'Enter a valid email address.', { field: 'email' });
  const next = safeNext(str(input.next, 1000) || null);
  if (!d.send) return fail(503, NOT_CONFIGURED, { code: 'not_configured' });
  if (await looksAutomated(d)) return fail(403, BOT, { code: 'bot' });
  if (!(await allowed(d, 'recovery', email, ip))) return fail(429, TOO_MANY, { code: 'rate_limited' });

  // Only confirmed accounts get a reset email. A never-confirmed sign-up has nothing to reset
  // (signing up again sends a fresh code), and skipping it halves what a form-abusing bot can
  // make us send to a stranger.
  const existing = await d.accountStatus(email);
  if (!existing?.confirmed) return ok();
  const token = await d.recoveryToken(email);
  if (!token) { d.log?.('forgot: could not mint recovery token'); return ok(); }
  const mail = authEmail('recovery', { code: token.otp, link: emailLink(d.siteUrl, 'recovery', token.hashedToken, next), siteUrl: d.siteUrl });
  const sent = await d.send({ to: email, ...mail });
  if (!sent.ok) d.log?.(`forgot: ${sent.error}`);
  return ok();
}

/**
 * POST /api/auth/login {handle, password} → session tokens for the browser to adopt. Email
 * logins happen in the browser directly; only usernames need the server, because the email
 * behind a username is never sent to the client.
 */
export async function loginWithHandle(input: Record<string, unknown>, ip: string | null, d: AuthServerDeps): Promise<FlowResult> {
  const handle = normalizeHandle(str(input.handle, 64));
  const password = str(input.password, 200);
  if (!handle || !password) return fail(400, 'Enter your username and password.');
  if (!(await allowed(d, 'login', handle, ip))) return fail(429, TOO_MANY, { code: 'rate_limited' });

  const email = await d.emailForHandle(handle);
  if (!email) return fail(401, WRONG_LOGIN, { code: 'invalid' });
  const res = await d.passwordSignIn(email, password);
  if (res.ok) return ok({ session: res.session });
  if (res.code === 'unconfirmed') {
    return fail(403, 'Confirm your email first. Sign up again with the same email to get a new code.', { code: 'unconfirmed' });
  }
  if (res.code === 'invalid') return fail(401, WRONG_LOGIN, { code: 'invalid' });
  d.log?.(`login: ${res.message}`);
  return fail(502, 'Logging in didn’t work. Try again.');
}

/** GET /api/auth/handle?h= → is this username free? (Usernames are public anyway.) */
export async function handleAvailability(raw: string | null, d: AuthServerDeps): Promise<FlowResult> {
  const handle = normalizeHandle(raw ?? '');
  const problem = handleFormatProblem(handle);
  if (problem) return ok({ check: { handle, available: false, reason: problem, suggestions: [] } satisfies HandleCheck });
  const check = await d.checkHandle(handle);
  if (!check) return fail(502, 'We couldn’t check that username.');
  return ok({ check });
}

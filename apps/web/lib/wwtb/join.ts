/**
 * Joining WWTB with a team code (POST /api/auth/wwtb-join). Only for wwtb.poddn.com: the code the
 * admin sent a teammate stands in for the emailed confirmation code, so their Poddn account is
 * created already confirmed and linked to their roster row in one step. Sign-up everywhere else
 * still emails a code. Everything external is injected, so this is unit-tested without a network.
 *
 *   {step: 'check', code}                          → {ok, name, handle}   (the code isn't used up)
 *   {step: 'join', code, email, password, handle}  → {ok, name}           (then sign in with the password)
 *   {step: 'join-google', code, idToken, handle}   → {ok, name}: the same as 'join' with a verified
 *       Google login instead of email + password (then the browser signs in with the same token,
 *       which Supabase links to this account by its verified email)
 *   {step: 'google', idToken}                      → {ok} only if a Poddn account already has that
 *       Google email. "Continue with Google" on the WWTB sign-in card asks this before handing the
 *       token to Supabase, so the page doesn't sign a newcomer up by accident (new teammates use
 *       Google from the join form, after their code checks out). It's a courtesy check in the
 *       browser, not access control: what someone can see on WWTB is decided in the database
 *       (wwtb.viewer(), the roster) for every account, however it was created.
 */
import { handleFormatProblem, normalizeHandle, type HandleCheck } from '@poddn/core';
import { passwordProblem } from '@/lib/auth';
import { parseEmail, type FlowResult } from '@/lib/auth-server/flows';

export interface WwtbJoinDeps {
  hash(value: string): string;
  allow(kind: 'wwtb_join' | 'wwtb_google', keyHash: string, ipHash: string | null, perKey: number, perIp: number): Promise<boolean>;
  /** The roster name a live code was made for, or null. */
  peekCode(code: string): Promise<string | null>;
  accountStatus(email: string): Promise<{ userId: string; confirmed: boolean; handle: string | null } | null>;
  checkHandle(handle: string): Promise<HandleCheck | null>;
  createConfirmedUser(p: { email: string; password?: string; handle: string }):
    Promise<{ ok: true; userId: string } | { ok: false; code: 'exists' | 'weak_password' | 'error'; message: string }>;
  /** Links the account to the code's roster row and uses the code up. */
  redeem(userId: string, code: string): Promise<{ ok: boolean; name?: string; error?: string }>;
  deleteUser(userId: string): Promise<void>;
  /** The verified email in a Google ID token issued to our web client, or null. */
  verifyGoogleToken(idToken: string): Promise<{ email: string } | null>;
  log?(message: string): void;
}

export const JOIN_LIMITS = { checkPerIp: 20, joinPerEmail: 5, joinPerIp: 10, googlePerIp: 60 } as const;

const ok = (body: Record<string, unknown> = {}): FlowResult => ({ status: 200, body: { ok: true, ...body } });
const fail = (status: number, error: string, extra: Record<string, unknown> = {}): FlowResult => ({ status, body: { ok: false, error, ...extra } });
const TOO_MANY = 'Too many tries. Wait a while, or ask the admin for help.';
const BAD_CODE = 'That code doesn’t work. Check it, or ask the admin for a new one.';
const NO_ACCOUNT = 'There’s no Poddn account for that Google login yet. New to the team? Use “Have a team code? Join here”.';
const EXISTS = 'There’s already a Poddn account with that email. Sign in with it, then enter your code.';
const GOOGLE_FAILED = 'Google sign-in didn’t work. Try again.';

function str(v: unknown, max = 500): string {
  return typeof v === 'string' ? v.slice(0, max) : '';
}

/** A username to start from: the roster name, or Poddn's first suggestion if that's taken. */
async function suggestHandle(name: string, d: WwtbJoinDeps): Promise<string> {
  const base = normalizeHandle(name.replace(/\s+/g, '.'));
  if (handleFormatProblem(base)) return '';
  const check = await d.checkHandle(base);
  if (!check) return '';
  return check.available ? base : (check.suggestions[0] ?? '');
}

export async function wwtbJoin(input: Record<string, unknown>, ip: string | null, d: WwtbJoinDeps): Promise<FlowResult> {
  const step = str(input.step, 20);
  const code = str(input.code, 40);
  const ipHash = ip ? d.hash(`ip:${ip}`) : null;

  if (step === 'check') {
    if (!code.trim()) return fail(400, 'Enter your team code.', { field: 'code' });
    if (!(await d.allow('wwtb_join', d.hash(`wwtb-check:${ip ?? 'unknown'}`), ipHash, JOIN_LIMITS.checkPerIp, JOIN_LIMITS.checkPerIp))) {
      return fail(429, TOO_MANY, { code: 'rate_limited' });
    }
    const name = await d.peekCode(code);
    if (!name) return fail(400, BAD_CODE, { field: 'code', code: 'bad_code' });
    return ok({ name, handle: await suggestHandle(name, d) });
  }

  if (step === 'google') {
    const token = str(input.idToken, 4096);
    if (!token) return fail(400, 'Google sign-in didn’t work. Try again.');
    if (!(await d.allow('wwtb_google', d.hash(`wwtb-google:${ip ?? 'unknown'}`), ipHash, JOIN_LIMITS.googlePerIp, JOIN_LIMITS.googlePerIp))) {
      return fail(429, TOO_MANY, { code: 'rate_limited' });
    }
    const google = await d.verifyGoogleToken(token);
    if (!google) return fail(400, 'Google sign-in didn’t work. Try again.');
    const account = await d.accountStatus(google.email);
    if (!account?.confirmed) return fail(404, NO_ACCOUNT, { code: 'no_account' });
    return ok();
  }

  if (step !== 'join' && step !== 'join-google') return fail(400, 'Bad request.');
  const handle = normalizeHandle(str(input.handle, 64));
  const handleProblem = handleFormatProblem(handle);
  if (handleProblem) return fail(400, handleProblem, { field: 'handle' });
  let email: string | null;
  let password: string | undefined;
  if (step === 'join-google') {
    const google = await d.verifyGoogleToken(str(input.idToken, 4096));
    if (!google) return fail(400, GOOGLE_FAILED);
    email = google.email;
  } else {
    email = parseEmail(input.email);
    if (!email) return fail(400, 'Enter a valid email address.', { field: 'email' });
    password = str(input.password, 200);
    const pwProblem = passwordProblem(password);
    if (pwProblem) return fail(400, pwProblem, { field: 'password' });
  }

  if (!(await d.allow('wwtb_join', d.hash(`wwtb-join:${email}`), ipHash, JOIN_LIMITS.joinPerEmail, JOIN_LIMITS.joinPerIp))) {
    return fail(429, TOO_MANY, { code: 'rate_limited' });
  }
  if (!(await d.peekCode(code))) return fail(400, BAD_CODE, { field: 'code', code: 'bad_code' });

  const existing = await d.accountStatus(email);
  if (existing?.confirmed) return fail(409, EXISTS, { code: 'exists', field: 'email' });
  // A never-confirmed Poddn sign-up for this email is replaced, so its username is free to reuse.
  if (!(existing && existing.handle === handle)) {
    const check = await d.checkHandle(handle);
    if (!check) return fail(502, 'We couldn’t check that username. Try again.');
    if (!check.available) return fail(409, check.reason ?? 'That username is taken.', { code: 'handle', field: 'handle', suggestions: check.suggestions });
  }
  if (existing) await d.deleteUser(existing.userId);

  const created = await d.createConfirmedUser({ email, handle, ...(password ? { password } : {}) });
  if (!created.ok) {
    if (created.code === 'exists') return fail(409, EXISTS, { code: 'exists', field: 'email' });
    if (created.code === 'weak_password') return fail(400, created.message || 'Choose a stronger password.', { field: 'password' });
    d.log?.(`wwtb join: create failed: ${created.message}`);
    return fail(502, 'We couldn’t create your account. Try again.');
  }
  const linked = await d.redeem(created.userId, code);
  if (!linked.ok) {
    // Someone used the code a moment ago, or it was replaced: don't leave an account behind.
    await d.deleteUser(created.userId);
    return fail(400, linked.error ?? BAD_CODE, { field: 'code', code: 'bad_code' });
  }
  return ok({ name: linked.name ?? null });
}

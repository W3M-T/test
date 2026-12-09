/**
 * Sign-in helpers shared by /login, /auth/callback and the header. Pure, so they're unit-tested.
 */
import { MIN_AGE } from '@poddn/core';

/**
 * Where people go after signing in when nothing asked for somewhere else: "/", which sends a
 * signed-in visitor on to what they last did, listening or recording (proxy.ts, lib/resume.ts).
 */
export const DEFAULT_AFTER_LOGIN = '/';

/**
 * True if the request carries a Supabase session cookie (`sb-<ref>-auth-token`, split into
 * `.0`, `.1`… when large). Presence only: an expired session still lands on /listen or /record,
 * which work signed out (/record asks the visitor to log in), so a stale cookie never strands anyone.
 */
export function hasSessionCookie(cookies: ReadonlyArray<{ name: string; value: string }>): boolean {
  return cookies.some((c) => /^sb-[a-z0-9]+-auth-token(\.\d+)?$/.test(c.name) && c.value.length > 0);
}

/**
 * Where to send someone after signing in. Only same-site paths are allowed, so a crafted
 * ?next= can't bounce a fresh session to another origin (open redirect).
 */
export function safeNext(raw: string | null | undefined, fallback: string = DEFAULT_AFTER_LOGIN): string {
  if (!raw) return fallback;
  let v: string;
  try {
    v = decodeURIComponent(raw);
  } catch {
    return fallback;
  }
  // Control characters (incl. newlines/tabs that browsers strip) are never part of a real path.
  if (/[\u0000-\u001f\u007f]/.test(v)) return fallback;
  if (!v.startsWith('/') || v.startsWith('//') || v.startsWith('/\\')) return fallback;
  // Never loop back into the auth flow itself.
  const path = v.split(/[?#]/)[0] ?? v;
  if (AUTH_PAGES.includes(path) || v.startsWith('/auth/')) return fallback;
  return v;
}

/** Pages that are part of signing in; never a destination after it. */
export const AUTH_PAGES = ['/login', '/signup', '/forgot-password', '/reset-password'];

function withNext(page: string, next?: string | null): string {
  const n = safeNext(next ?? null, '');
  return n ? `${page}?next=${encodeURIComponent(n)}` : page;
}

export const loginHref = (next?: string | null) => withNext('/login', next);
export const signupHref = (next?: string | null) => withNext('/signup', next);
export const forgotHref = (next?: string | null) => withNext('/forgot-password', next);

/** Where an emailed link lands: /auth/callback verifies it, then continues to `next`. */
export function callbackUrl(origin: string, next: string): string {
  return `${origin.replace(/\/+$/, '')}/auth/callback?next=${encodeURIComponent(safeNext(next))}`;
}

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const PASSWORD_MIN = 8;
/** bcrypt (Supabase Auth) only reads the first 72 bytes. */
export const PASSWORD_MAX_BYTES = 72;

export function passwordProblem(password: string): string | null {
  if (password.length < PASSWORD_MIN) return `Use at least ${PASSWORD_MIN} characters.`;
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return 'That password is too long (72 bytes max).';
  if (!/\S/.test(password)) return 'A password can’t be only spaces.';
  return null;
}

/** Whole years between a YYYY-MM-DD birthdate and today, or null if it isn't a real past date. */
export function ageFrom(birthdate: string, today: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthdate);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  const ty = today.getUTCFullYear();
  const tm = today.getUTCMonth() + 1;
  const td = today.getUTCDate();
  if (y > ty || (y === ty && (mo > tm || (mo === tm && d > td)))) return null;
  let age = ty - y;
  if (tm < mo || (tm === mo && td < d)) age -= 1;
  return age > 120 ? null : age;
}

/** Client-side feedback only; complete_onboarding() enforces the age gate in the database. */
export function birthdateProblem(birthdate: string, today: Date = new Date()): string | null {
  if (!birthdate) return 'Enter your date of birth.';
  const age = ageFrom(birthdate, today);
  if (age === null) return 'Enter a valid date of birth.';
  if (age < MIN_AGE) return `You need to be ${MIN_AGE} or older to use Poddn.`;
  return null;
}

/** Messages the sign-in link handler itself puts in ?error= (shown as they are). */
export const LINK_MESSAGES = {
  incomplete: 'That link is incomplete. Request a new code.',
  verifier: 'Open the link in the same browser you requested it from, or type the 6-digit code instead.',
  config: 'Sign-in isn’t configured on this deployment.',
} as const;

/**
 * The ?error= on a sign-in page comes from a URL anyone can craft, so only known messages are shown
 * as written; anything else becomes a known one (never the link's own text).
 */
export function linkErrorText(raw: string | null | undefined): string {
  const r = (raw ?? '').trim();
  if ((Object.values(LINK_MESSAGES) as string[]).includes(r)) return r;
  const friendly = friendlyAuthError(r);
  return friendly === (r || 'Something went wrong. Try again.') ? 'That link didn’t work. Request a new code and try again.' : friendly;
}

/** Supabase Auth errors → messages people can act on. */
export function friendlyAuthError(message: string | null | undefined): string {
  const m = (message ?? '').toLowerCase();
  if (!m) return 'Something went wrong. Try again.';
  if (m.includes('invalid login credentials')) return 'Wrong email, username or password.';
  if (m.includes('email not confirmed')) return 'Confirm your email first. Sign up again with the same email to get a new code.';
  if (m.includes('should be different from the old password')) return 'Choose a password you haven’t used here before.';
  if (m.includes('password should be') || m.includes('weak password')) return 'Choose a stronger password: at least 8 characters, mixing letters and numbers.';
  if (m.includes('expired') || m.includes('invalid') && m.includes('token')) return 'That code is wrong or has expired. Request a new one.';
  if (m.includes('only request this after') || m.includes('rate limit') || m.includes('too many')) {
    return 'Too many attempts. Wait a minute, then request a new code.';
  }
  if (m.includes('signups not allowed') || m.includes('signup is disabled')) return 'New sign-ups are closed right now.';
  if (m.includes('not authorized') || m.includes('error sending')) {
    return 'We couldn’t send an email to that address. Check it, or try again in a few minutes.';
  }
  if (m.includes('invalid') && m.includes('email')) return 'Enter a valid email address.';
  return message ?? 'Something went wrong. Try again.';
}

import { NextRequest, type NextResponse } from 'next/server';
import { describe, expect, it, vi } from 'vitest';
import { ageFrom, birthdateProblem, callbackUrl, friendlyAuthError, loginHref, safeNext } from '@/lib/auth';
import { handleAuthCallback, type CallbackAuth } from '@/lib/auth-callback';
import { googleClientId } from '@/lib/google-auth';

describe('safeNext (no open redirects after sign-in)', () => {
  it('keeps same-site paths with their query', () => {
    expect(safeNext('/listen')).toBe('/listen');
    expect(safeNext('/u/maya?tab=replies')).toBe('/u/maya?tab=replies');
    expect(safeNext(encodeURIComponent('/b/123'))).toBe('/b/123');
  });
  it('rejects other origins and protocol tricks', () => {
    for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', 'evil.com', '%2F%2Fevil.com', '/x\n']) {
      expect(safeNext(bad)).toBe('/record');
    }
  });
  it('never loops back into the auth flow', () => {
    expect(safeNext('/login')).toBe('/record');
    expect(safeNext('/login?next=/x')).toBe('/record');
    expect(safeNext('/auth/callback')).toBe('/record');
  });
  it('falls back on empty or malformed input', () => {
    expect(safeNext(null)).toBe('/record');
    expect(safeNext('')).toBe('/record');
    expect(safeNext('%E0%A4%A')).toBe('/record');
    expect(safeNext(null, '/')).toBe('/');
  });
});

describe('login links', () => {
  it('loginHref carries a safe next', () => {
    expect(loginHref('/u/maya')).toBe('/login?next=%2Fu%2Fmaya');
    expect(loginHref('https://evil.com')).toBe('/login');
    expect(loginHref()).toBe('/login');
  });
  it('callbackUrl points the email link back at this site', () => {
    expect(callbackUrl('https://poddn.test/', '/listen')).toBe('https://poddn.test/auth/callback?next=%2Flisten');
    expect(callbackUrl('https://poddn.test', '//evil.com')).toBe('https://poddn.test/auth/callback?next=%2Frecord');
  });
});

describe('age gate feedback', () => {
  const today = new Date(Date.UTC(2026, 11, 4));
  it('computes whole years', () => {
    expect(ageFrom('2000-12-04', today)).toBe(26);
    expect(ageFrom('2000-12-05', today)).toBe(25);
    expect(ageFrom('2013-12-04', today)).toBe(13);
  });
  it('rejects impossible and future dates', () => {
    expect(ageFrom('2001-02-29', today)).toBeNull();
    expect(ageFrom('2030-01-01', today)).toBeNull();
    expect(ageFrom('1800-01-01', today)).toBeNull();
    expect(ageFrom('12/04/2000', today)).toBeNull();
  });
  it('explains what is wrong', () => {
    expect(birthdateProblem('', today)).toMatch(/date of birth/);
    // Minimum age 16: a day short is refused, 16 today is fine, 13–15 are refused.
    expect(birthdateProblem('2010-12-05', today)).toMatch(/16 or older/);
    expect(birthdateProblem('2010-12-04', today)).toBeNull();
    expect(birthdateProblem('2011-06-01', today)).toMatch(/16 or older/);
  });
});

describe('friendlyAuthError', () => {
  it('maps common Supabase messages', () => {
    expect(friendlyAuthError('Token has expired or is invalid')).toMatch(/expired/);
    expect(friendlyAuthError('For security purposes, you can only request this after 47 seconds.')).toMatch(/Too many/);
    expect(friendlyAuthError('Email rate limit exceeded')).toMatch(/Too many/);
    expect(friendlyAuthError('Signups not allowed for otp')).toMatch(/closed/);
    expect(friendlyAuthError('Email address not authorized')).toMatch(/couldn’t send/);
    expect(friendlyAuthError('Something unusual')).toBe('Something unusual');
    expect(friendlyAuthError(null)).toMatch(/went wrong/);
  });
});

describe('GET /auth/callback', () => {
  const req = (q: string) => new NextRequest(`https://poddn.test/auth/callback?${q}`);
  const fake = (result: { message: string } | null = null) => {
    const auth: CallbackAuth & { exchangeCodeForSession: ReturnType<typeof vi.fn>; verifyOtp: ReturnType<typeof vi.fn> } = {
      exchangeCodeForSession: vi.fn(async () => ({ error: result })),
      verifyOtp: vi.fn(async () => ({ error: result })),
    };
    const factory = vi.fn((_req: NextRequest, res: NextResponse) => {
      res.cookies.set('sb-test-auth-token', 'session');
      return { auth };
    });
    return { auth, factory };
  };
  const location = (res: Response) => new URL(res.headers.get('location')!);

  it('exchanges a PKCE code, sets the session cookie and finishes on /login', async () => {
    const { auth, factory } = fake();
    const res = await handleAuthCallback(req('code=abc&next=%2Fu%2Fmaya'), factory);
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc');
    const loc = location(res);
    expect(loc.origin).toBe('https://poddn.test');
    expect(loc.pathname).toBe('/login');
    expect(loc.searchParams.get('next')).toBe('/u/maya');
    expect(loc.searchParams.get('done')).toBe('1');
    expect(res.headers.get('set-cookie')).toContain('sb-test-auth-token=session');
  });

  it('on wwtb.poddn.com (Continue with Google), goes back to the board, not Poddn’s /login', async () => {
    const { auth, factory } = fake();
    const wreq = (q: string) => new NextRequest(`https://wwtb.poddn.com/auth/callback?${q}`, { headers: { host: 'wwtb.poddn.com' } });
    let res = await handleAuthCallback(wreq('code=abc&next=%2Frundown'), factory);
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith('abc');
    expect(location(res).href).toBe('https://wwtb.poddn.com/rundown');
    expect(res.headers.get('set-cookie')).toContain('sb-test-auth-token=session');
    res = await handleAuthCallback(wreq('code=abc'), factory);
    expect(location(res).href).toBe('https://wwtb.poddn.com/');
    res = await handleAuthCallback(wreq('error=access_denied'), factory);
    expect(location(res).href).toBe('https://wwtb.poddn.com/');
    // a password-reset link still goes to the reset page (it exists on the WWTB host)
    res = await handleAuthCallback(wreq('token_hash=th&type=recovery&next=%2F'), factory);
    expect(location(res).pathname).toBe('/reset-password');
    expect(location(res).searchParams.get('next')).toBe('/');
    res = await handleAuthCallback(wreq('type=recovery&error=expired'), factory);
    expect(location(res).pathname).toBe('/forgot-password');
  });

  it('verifies a token_hash link', async () => {
    const { auth, factory } = fake();
    const res = await handleAuthCallback(req('token_hash=th&type=magiclink'), factory);
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'th', type: 'magiclink' });
    expect(location(res).searchParams.get('done')).toBe('1');
  });

  it('confirms a sign-up link, then finishes profile setup on /login', async () => {
    const { auth, factory } = fake();
    const res = await handleAuthCallback(req('token_hash=th&type=signup&next=%2Fb%2F1'), factory);
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'th', type: 'signup' });
    expect(location(res).pathname).toBe('/login');
    expect(location(res).searchParams.get('next')).toBe('/b/1');
    expect(res.headers.get('set-cookie')).toContain('sb-test-auth-token=session');
  });

  it('sends a password-reset link to /reset-password, and a dead one back to /forgot-password', async () => {
    const ok = fake();
    const res = await handleAuthCallback(req('token_hash=th&type=recovery&next=%2Flisten'), ok.factory);
    expect(ok.auth.verifyOtp).toHaveBeenCalledWith({ token_hash: 'th', type: 'recovery' });
    expect(location(res).pathname).toBe('/reset-password');
    expect(location(res).searchParams.get('next')).toBe('/listen');
    expect(res.headers.get('set-cookie')).toContain('sb-test-auth-token=session');

    const dead = fake({ message: 'Email link is invalid or has expired' });
    const bad = await handleAuthCallback(req('token_hash=th&type=recovery'), dead.factory);
    expect(location(bad).pathname).toBe('/forgot-password');
    expect(location(bad).searchParams.get('error')).toMatch(/expired/);
  });

  it('refuses to redirect off-site', async () => {
    const { factory } = fake();
    const res = await handleAuthCallback(req('code=abc&next=https%3A%2F%2Fevil.com'), factory);
    expect(location(res).origin).toBe('https://poddn.test');
    expect(location(res).searchParams.get('next')).toBe('/record');
  });

  it('reports expired links and failed exchanges without a session cookie', async () => {
    const { factory } = fake();
    const expired = await handleAuthCallback(req('error=access_denied&error_description=Email+link+is+invalid+or+has+expired'), factory);
    expect(location(expired).searchParams.get('error')).toMatch(/expired/);
    expect(factory).not.toHaveBeenCalled();

    const failing = fake({ message: 'invalid request: both auth code and code verifier should be non-empty' });
    const res = await handleAuthCallback(req('code=abc'), failing.factory);
    expect(location(res).searchParams.get('error')).toMatch(/same browser/);
    expect(res.headers.get('set-cookie') ?? '').not.toContain('sb-test-auth-token');
  });

  it('rejects incomplete links and unknown OTP types', async () => {
    const { factory } = fake();
    for (const q of ['', 'token_hash=th', 'token_hash=th&type=bogus']) {
      const res = await handleAuthCallback(req(q), factory);
      expect(location(res).searchParams.get('error')).toMatch(/incomplete/);
    }
    expect(factory).not.toHaveBeenCalled();
  });

  it('explains when Supabase is not configured', async () => {
    const res = await handleAuthCallback(req('code=abc'), () => null);
    expect(location(res).searchParams.get('error')).toMatch(/configured/);
  });
});

describe('Continue with Google', () => {
  it('uses the Poddn web client ID unless overridden or switched off', () => {
    expect(googleClientId({ v: undefined })).toMatch(/^72373325976-.*\.apps\.googleusercontent\.com$/);
    expect(googleClientId({ v: 'other.apps.googleusercontent.com' })).toBe('other.apps.googleusercontent.com');
    expect(googleClientId({ v: 'off' })).toBeNull();
  });
});

describe('linkErrorText (the ?error= on sign-in pages)', () => {
  it('shows the link handler’s own messages and known errors, never arbitrary text', async () => {
    const { linkErrorText, LINK_MESSAGES } = await import('@/lib/auth');
    expect(linkErrorText(LINK_MESSAGES.incomplete)).toBe(LINK_MESSAGES.incomplete);
    expect(linkErrorText('Email link is invalid or has expired')).toMatch(/expired/);
    expect(linkErrorText('Your account is locked. Call +1 555 0100 now.')).toBe('That link didn’t work. Request a new code and try again.');
  });
});

'use client';
/**
 * /login, /signup, /forgot-password and /reset-password. Every path ends the same way: a
 * session exists → first-time profile setup if needed → back to `next`.
 *
 *   login   email or username + password
 *   signup  email + username + password → 6-digit code from our email → profile setup
 *   forgot  email → 6-digit code → new password
 *   reset   arrived from the emailed reset link (session already set) → new password
 */
import { BRAND, HANDLE_RULES, handleFormatProblem, normalizeHandle, type HandleCheck } from '@poddn/core';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import Link from 'next/link';
import { GoogleButton } from './GoogleButton';
import { useCallback, useEffect, useRef, useState } from 'react';
import { EMAIL_RE, forgotHref, friendlyAuthError, linkErrorText, loginHref, passwordProblem, PASSWORD_MIN, signupHref } from '@/lib/auth';
import { checkHandleAvailable, postJson } from '@/lib/auth-client';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { AuthCard, CodeField, NoteView, PasswordField, type Note } from './AuthBits';
import { PasswordSignIn } from './PasswordSignIn';
import { loadOwnProfile, ProfileSetup, type OwnProfile } from './ProfileSetup';
import { clearDraft } from '@/lib/drafts';

export type AuthMode = 'login' | 'signup' | 'forgot' | 'reset';
type Phase = 'loading' | 'form' | 'profile' | 'signed-in' | 'blocked';

const RESEND_SECONDS = 60;

export function AuthFlow({ mode, next, initialError, fromLink }: { mode: AuthMode; next: string; initialError?: string | null; fromLink?: boolean }) {
  const sb = clientIsDemo ? null : browserSupabase();
  const [phase, setPhase] = useState<Phase>(sb ? 'loading' : 'form');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<OwnProfile | null>(null);
  const [blockedNote, setBlockedNote] = useState<string | null>(null);
  const initialNote: Note = initialError ? { kind: 'err', text: linkErrorText(initialError) } : null;

  const go = useCallback(() => { window.location.replace(next); }, [next]);

  const route = useCallback(async (u: User, autoContinue: boolean) => {
    if (!sb) return;
    setUser(u);
    const p = await loadOwnProfile(sb, u.id).catch(() => undefined);
    setProfile(p ?? null);
    if (p && !p.onboarded_at) { setPhase('profile'); return; }
    // Couldn't read the profile: don't skip setup by assuming it's done; stay here with Continue.
    if (autoContinue && p !== undefined) { go(); return; }
    setPhase('signed-in');
  }, [go, sb]);

  useEffect(() => {
    if (!sb) return;
    void sb.auth.getUser().then(({ data }) => {
      if (!data.user) { setPhase('form'); return; }
      // The reset link signs you in; the page then asks for the new password.
      if (mode === 'reset') { setUser(data.user); setPhase('form'); return; }
      void route(data.user, Boolean(fromLink));
    });
  }, [fromLink, mode, route, sb]);

  const signOut = async () => {
    if (!sb) return;
    await clearDraft();
    await sb.auth.signOut();
    setUser(null);
    setProfile(null);
    setPhase('form');
  };

  if (!sb) {
    return (
      <AuthCard eyebrow="Accounts" title={`Welcome to ${BRAND.name}`}>
        <div className="notice">This deployment is running in demo mode, so accounts are switched off. Connect Supabase to enable sign-in.</div>
        <Link href="/listen" className="btn btn-primary">Keep listening</Link>
      </AuthCard>
    );
  }

  if (phase === 'loading') return <AuthCard eyebrow="One moment" title="Checking your session…"><p className="muted" style={{ margin: 0 }}>Hang tight.</p></AuthCard>;

  if (phase === 'profile' && user && profile) {
    return (
      <ProfileSetup
        sb={sb}
        profile={profile}
        onDone={go}
        onBlocked={(msg) => { setBlockedNote(msg); setPhase('blocked'); void sb.auth.signOut(); }}
        onSignOut={() => void signOut()}
      />
    );
  }

  if (phase === 'blocked') {
    return (
      <AuthCard eyebrow="Sign up" title="We can’t create this account">
        {blockedNote && <div className="notice err" role="alert">{blockedNote}</div>}
        <Link href="/guidelines" className="btn btn-glass">Read the community guidelines</Link>
      </AuthCard>
    );
  }

  if (phase === 'signed-in' && user) {
    return (
      <AuthCard eyebrow="Logged in" title={profile ? `Hi, @${profile.handle}` : 'You’re logged in'}>
        <p className="muted" style={{ margin: 0 }}>
          {profile ? <><b>@{profile.handle}</b> · </> : null}{user.email}
        </p>
        <button className="btn btn-primary" onClick={go}>Continue</button>
        <div className="login-row">
          <Link className="mod-link" href={`/reset-password?next=${encodeURIComponent(next)}`}>Change password</Link>
          <button type="button" className="mod-link" onClick={() => void signOut()}>Log out</button>
        </div>
      </AuthCard>
    );
  }

  const onAuthed = (u: User) => void route(u, true);

  switch (mode) {
    case 'login':
      return (
        <AuthCard eyebrow="Log in" title="Welcome back">
          <PasswordSignIn sb={sb} next={next} onSignedIn={onAuthed} initialNote={initialNote} google />
        </AuthCard>
      );
    case 'signup':
      return <SignupForm sb={sb} next={next} onAuthed={onAuthed} initialNote={initialNote} />;
    case 'forgot':
      return <ForgotForm sb={sb} next={next} onAuthed={onAuthed} initialNote={initialNote} />;
    case 'reset':
      return user ? (
        <AuthCard eyebrow="Password" title="Choose a new password">
          <NewPasswordForm sb={sb} onDone={onAuthed} />
        </AuthCard>
      ) : (
        <AuthCard eyebrow="Password" title={initialNote ? 'That link has expired' : 'Reset your password'}>
          <NoteView note={initialNote} />
          <p className="muted" style={{ margin: 0 }}>
            {initialNote
              ? 'Reset links work once and expire after an hour. Get a fresh code and you’re back in.'
              : 'To choose a new password, open the link in your reset email in this browser, or get a code.'}
          </p>
          <Link href={forgotHref(next)} className="btn btn-primary">{initialNote ? 'Send a new code' : 'Get a code'}</Link>
        </AuthCard>
      );
  }
}

function Terms() {
  return (
    <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
      By creating an account you agree to the <Link href="/terms">Terms</Link> and <Link href="/guidelines">Community Guidelines</Link>, and confirm you’ve read the <Link href="/privacy">Privacy Policy</Link>.
    </p>
  );
}

function useCountdown() {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, () => setLeft(RESEND_SECONDS)] as const;
}

/** Live "is this username free?" while typing (debounced). */
function useHandleCheck(handle: string) {
  const [check, setCheck] = useState<HandleCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const seq = useRef(0);
  const formatProblem = handle ? handleFormatProblem(handle) : null;
  useEffect(() => {
    if (!handle || formatProblem) { setCheck(null); setChecking(false); return; }
    const id = ++seq.current;
    setChecking(true);
    const t = setTimeout(() => {
      void checkHandleAvailable(handle).then((c) => {
        if (id !== seq.current) return;
        setChecking(false);
        setCheck(c);
      });
    }, 400);
    return () => clearTimeout(t);
  }, [formatProblem, handle]);
  return { check, setCheck, checking, formatProblem };
}

function SignupForm({ sb, next, onAuthed, initialNote }: { sb: SupabaseClient; next: string; onAuthed: (u: User) => void; initialNote: Note }) {
  const [step, setStep] = useState<'details' | 'code'>('details');
  const [email, setEmail] = useState('');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(initialNote);
  const [resendIn, startCountdown] = useCountdown();
  const { check, setCheck, checking, formatProblem } = useHandleCheck(handle);

  const cleanEmail = email.trim().toLowerCase();
  const pwProblem = password ? passwordProblem(password) : null;
  const handleNote = formatProblem ?? (checking ? 'Checking…' : check && !check.available ? check.reason : check?.available ? 'Available' : null);
  const ready = EMAIL_RE.test(cleanEmail) && !!handle && !formatProblem && check?.available !== false && !passwordProblem(password) && !busy;

  const send = async () => {
    setBusy(true);
    setNote(null);
    const res = await postJson('/api/auth/signup', { email: cleanEmail, password, handle, next });
    setBusy(false);
    if (res.ok) {
      setStep('code');
      setCode('');
      startCountdown();
      setNote({ kind: 'info', text: <>We sent a 6-digit code to <b>{cleanEmail}</b>. It can take a minute; check spam if it’s not there.</> });
      return;
    }
    if (res.code === 'handle') {
      setStep('details');
      setCheck({ handle, available: false, reason: res.error ?? 'That username is taken.', suggestions: res.suggestions ?? [] });
      return;
    }
    setStep('details');
    setNote({
      kind: 'err',
      text: res.code === 'exists'
        ? <>There’s already an account with that email. <Link href={loginHref(next)}>Log in</Link> or <Link href={forgotHref(next)}>reset your password</Link>.</>
        : res.error ?? 'Something went wrong. Try again.',
    });
  };

  const verify = async () => {
    setBusy(true);
    setNote(null);
    const { data, error } = await sb.auth.verifyOtp({ email: cleanEmail, token: code.trim(), type: 'signup' });
    setBusy(false);
    if (error || !data.user) { setNote({ kind: 'err', text: friendlyAuthError(error?.message ?? 'invalid token') }); return; }
    onAuthed(data.user);
  };

  if (step === 'code') {
    return (
      <AuthCard eyebrow="Check your email" title="Enter your code">
        <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (!busy && code.length >= 6) void verify(); }}>
          <CodeField id="signup-code" value={code} onChange={setCode} help="Or tap the button in the email: it confirms you in this browser too." />
          <button type="submit" className="btn btn-primary" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Confirm email'}</button>
          <div className="login-row">
            <button type="button" className="mod-link" onClick={() => { setStep('details'); setNote(null); }}>Change details</button>
            <button type="button" className="mod-link" disabled={busy || resendIn > 0} onClick={() => void send()}>
              {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
            </button>
          </div>
          <NoteView note={note} />
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard eyebrow="Sign up · free" title="Every kind of parent, welcome">
      <p className="muted auth-welcome">
        Moms, dads, grandparents, step-parents, single parents, foster and adoptive parents, guardians, and anyone helping raise a kid. Only your @username is shown, and there’s no camera, ever.
      </p>
      <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (ready) void send(); }}>
        <div className="field">
          <label htmlFor="signup-email">Email</label>
          <input id="signup-email" className="input" type="email" autoComplete="email" autoFocus value={email}
            onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </div>
        <div className="field">
          <label htmlFor="signup-handle">Username</label>
          <div className="handle-input">
            <span aria-hidden>@</span>
            <input id="signup-handle" className="input" autoComplete="username" autoCapitalize="none" spellCheck={false} value={handle}
              onChange={(e) => setHandle(normalizeHandle(e.target.value))} placeholder="yourname" aria-describedby="signup-handle-note" />
          </div>
          <span id="signup-handle-note" className={`faint handle-note${check?.available ? ' ok' : handleNote && !check?.available && !checking ? ' bad' : ''}`}>
            {handleNote ?? HANDLE_RULES}
          </span>
          {check && !check.available && check.suggestions.length > 0 && (
            <div className="chips">
              {check.suggestions.map((s) => (
                <button key={s} type="button" className="pill" onClick={() => setHandle(s)}>@{s}</button>
              ))}
            </div>
          )}
        </div>
        <PasswordField id="signup-password" label="Password" value={password} onChange={setPassword} autoComplete="new-password"
          hint={<span className={pwProblem ? 'bad' : ''}>{pwProblem ?? `At least ${PASSWORD_MIN} characters.`}</span>} />
        <button type="submit" className="btn btn-primary" disabled={!ready}>{busy ? 'Sending code…' : 'Create account'}</button>
        <NoteView note={note} />
        <GoogleButton sb={sb} onSignedIn={onAuthed} text="signup_with" onError={(m) => setNote({ kind: 'err', text: m })} />
        <p className="muted auth-switch">Already have an account? <Link href={loginHref(next)}>Log in</Link></p>
        <Terms />
      </form>
    </AuthCard>
  );
}

function ForgotForm({ sb, next, onAuthed, initialNote }: { sb: SupabaseClient; next: string; onAuthed: (u: User) => void; initialNote: Note }) {
  const [step, setStep] = useState<'email' | 'code' | 'password'>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(initialNote);
  const [resendIn, startCountdown] = useCountdown();
  const cleanEmail = email.trim().toLowerCase();

  const send = async () => {
    setBusy(true);
    setNote(null);
    const res = await postJson('/api/auth/forgot', { email: cleanEmail, next });
    setBusy(false);
    if (!res.ok) { setNote({ kind: 'err', text: res.error ?? 'Something went wrong. Try again.' }); return; }
    setStep('code');
    setCode('');
    startCountdown();
    setNote({ kind: 'info', text: <>If <b>{cleanEmail}</b> has an account, a 6-digit code is on its way. Check spam if it’s not there in a minute.</> });
  };

  const verify = async () => {
    setBusy(true);
    setNote(null);
    const { data, error } = await sb.auth.verifyOtp({ email: cleanEmail, token: code.trim(), type: 'recovery' });
    setBusy(false);
    if (error || !data.user) { setNote({ kind: 'err', text: friendlyAuthError(error?.message ?? 'invalid token') }); return; }
    setStep('password');
  };

  if (step === 'password') {
    return (
      <AuthCard eyebrow="Password" title="Choose a new password">
        <NewPasswordForm sb={sb} onDone={onAuthed} />
      </AuthCard>
    );
  }

  if (step === 'code') {
    return (
      <AuthCard eyebrow="Check your email" title="Enter your code">
        <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (!busy && code.length >= 6) void verify(); }}>
          <CodeField id="reset-code" value={code} onChange={setCode} help="Or tap the button in the email to reset in this browser." />
          <button type="submit" className="btn btn-primary" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Continue'}</button>
          <div className="login-row">
            <button type="button" className="mod-link" onClick={() => { setStep('email'); setNote(null); }}>Use a different email</button>
            <button type="button" className="mod-link" disabled={busy || resendIn > 0} onClick={() => void send()}>
              {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
            </button>
          </div>
          <NoteView note={note} />
        </form>
      </AuthCard>
    );
  }

  return (
    <AuthCard eyebrow="Forgot password" title="Reset your password">
      <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (!busy && EMAIL_RE.test(cleanEmail)) void send(); }}>
        <p className="muted" style={{ margin: 0 }}>Enter the email on your account. We’ll send a code to set a new password.</p>
        <div className="field">
          <label htmlFor="forgot-email">Email</label>
          <input id="forgot-email" className="input" type="email" autoComplete="email" autoFocus value={email}
            onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        </div>
        <button type="submit" className="btn btn-primary" disabled={busy || !EMAIL_RE.test(cleanEmail)}>{busy ? 'Sending…' : 'Send code'}</button>
        <NoteView note={note} />
        <p className="muted auth-switch">Remembered it? <Link href={loginHref(next)}>Log in</Link> · New here? <Link href={signupHref(next)}>Sign up</Link></p>
      </form>
    </AuthCard>
  );
}

function NewPasswordForm({ sb, onDone }: { sb: SupabaseClient; onDone: (u: User) => void }) {
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(null);
  const problem = password ? passwordProblem(password) : null;

  const save = async () => {
    setBusy(true);
    setNote(null);
    const { data, error } = await sb.auth.updateUser({ password });
    setBusy(false);
    if (error || !data.user) { setNote({ kind: 'err', text: friendlyAuthError(error?.message) }); return; }
    setNote({ kind: 'ok', text: 'Password updated.' });
    onDone(data.user);
  };

  return (
    <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (!busy && !passwordProblem(password)) void save(); }}>
      <PasswordField id="new-password" label="New password" value={password} onChange={setPassword} autoComplete="new-password" autoFocus
        hint={<span className={problem ? 'bad' : ''}>{problem ?? `At least ${PASSWORD_MIN} characters.`}</span>} />
      <button type="submit" className="btn btn-primary" disabled={busy || !!passwordProblem(password)}>{busy ? 'Saving…' : 'Save password'}</button>
      <NoteView note={note} />
    </form>
  );
}

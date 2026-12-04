'use client';
/**
 * /login: email → 6-digit code → (first time) profile setup → back to where you were.
 * New accounts are created on first sign-in (open sign-up). Profile setup calls
 * complete_onboarding(), which enforces the username rules and the 13+ age gate.
 */
import { BRAND, HANDLE_RULES, handleFormatProblem, normalizeHandle, TOPICS, type HandleCheck } from '@poddn/core';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { birthdateProblem, callbackUrl, EMAIL_RE, friendlyAuthError } from '@/lib/auth';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';

type Step = 'loading' | 'email' | 'code' | 'profile' | 'signed-in' | 'blocked';
type Note = { kind: 'ok' | 'err' | 'info'; text: string } | null;
interface OwnProfile { handle: string; display_name: string; onboarded_at: string | null; topics: string[] }

const RESEND_SECONDS = 60;
const MAX_TOPICS = 5;

async function loadOwnProfile(sb: SupabaseClient, uid: string): Promise<OwnProfile | null> {
  const { data } = await sb.from('profiles').select('handle, display_name, onboarded_at, topics').eq('id', uid).maybeSingle();
  return (data as OwnProfile | null) ?? null;
}

export function LoginFlow({ next, initialError, fromLink }: { next: string; initialError?: string | null; fromLink?: boolean }) {
  const sb = clientIsDemo ? null : browserSupabase();
  const [step, setStep] = useState<Step>(sb ? 'loading' : 'email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(initialError ? { kind: 'err', text: friendlyAuthError(initialError) } : null);
  const [resendIn, setResendIn] = useState(0);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<OwnProfile | null>(null);

  const go = useCallback(() => { window.location.replace(next); }, [next]);

  // Decide what to show for whoever is (or isn't) signed in.
  const route = useCallback(async (u: User, autoContinue: boolean) => {
    if (!sb) return;
    setUser(u);
    const p = await loadOwnProfile(sb, u.id);
    setProfile(p);
    if (p && !p.onboarded_at) { setStep('profile'); return; }
    if (autoContinue) { go(); return; }
    setStep('signed-in');
  }, [go, sb]);

  useEffect(() => {
    if (!sb) return;
    void sb.auth.getUser().then(({ data }) => {
      if (data.user) void route(data.user, Boolean(fromLink));
      else setStep('email');
    });
  }, [fromLink, route, sb]);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [resendIn]);

  const sendCode = async () => {
    if (!sb) return;
    setBusy(true);
    setNote(null);
    const { error } = await sb.auth.signInWithOtp({
      email: email.trim().toLowerCase(),
      options: { shouldCreateUser: true, emailRedirectTo: callbackUrl(window.location.origin, next) },
    });
    setBusy(false);
    if (error) { setNote({ kind: 'err', text: friendlyAuthError(error.message) }); return; }
    setStep('code');
    setCode('');
    setResendIn(RESEND_SECONDS);
    setNote({ kind: 'info', text: `Check ${email.trim()} for your sign-in code. It can take a minute to arrive.` });
  };

  const verify = async () => {
    if (!sb) return;
    setBusy(true);
    setNote(null);
    const { data, error } = await sb.auth.verifyOtp({ email: email.trim().toLowerCase(), token: code.trim(), type: 'email' });
    setBusy(false);
    if (error || !data.user) { setNote({ kind: 'err', text: friendlyAuthError(error?.message ?? 'invalid token') }); return; }
    await route(data.user, true);
  };

  const signOut = async () => {
    if (!sb) return;
    await sb.auth.signOut();
    setUser(null);
    setProfile(null);
    setEmail('');
    setCode('');
    setNote(null);
    setStep('email');
  };

  if (!sb) {
    return (
      <Card eyebrow="Sign in" title={`Welcome to ${BRAND.name}`}>
        <div className="notice">This deployment is running in demo mode, so accounts are switched off. Connect Supabase to enable sign-in.</div>
        <Link href="/listen" className="btn btn-primary">Keep listening</Link>
      </Card>
    );
  }

  if (step === 'loading') return <Card eyebrow="Sign in" title="One moment…"><p className="muted">Checking your session…</p></Card>;

  if (step === 'profile' && user && profile) {
    return (
      <ProfileSetup
        sb={sb}
        profile={profile}
        onDone={go}
        onBlocked={(msg) => { setNote({ kind: 'err', text: msg }); setStep('blocked'); void sb.auth.signOut(); }}
        onSignOut={signOut}
      />
    );
  }

  if (step === 'blocked') {
    return (
      <Card eyebrow="Sign in" title="We can’t create this account">
        {note && <div className="notice err" role="alert">{note.text}</div>}
        <Link href="/guidelines" className="btn btn-glass">Read the community guidelines</Link>
      </Card>
    );
  }

  if (step === 'signed-in' && user) {
    return (
      <Card eyebrow="Signed in" title={profile ? `Hi, ${profile.display_name || '@' + profile.handle}` : 'You’re signed in'}>
        <p className="muted" style={{ margin: 0 }}>
          Signed in as {profile ? <b>@{profile.handle}</b> : null}{profile ? ' · ' : ''}{user.email}
        </p>
        <button className="btn btn-primary" onClick={go}>Continue</button>
        <button className="btn btn-glass btn-sm" onClick={() => void signOut()}>Sign out</button>
      </Card>
    );
  }

  return (
    <Card eyebrow={step === 'code' ? 'Check your email' : 'Sign in or create an account'} title={step === 'code' ? 'Enter your code' : `Welcome to ${BRAND.name}`}>
      {step === 'email' ? (
        <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (!busy && EMAIL_RE.test(email.trim())) void sendCode(); }}>
          <p className="muted" style={{ margin: 0 }}>No passwords. We’ll email you a 6-digit code. New here? The same code creates your account.</p>
          <div className="field">
            <label htmlFor="login-email">Email</label>
            <input id="login-email" className="input" type="email" autoComplete="email" autoFocus value={email}
              onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || !EMAIL_RE.test(email.trim())}>{busy ? 'Sending…' : 'Email me a code'}</button>
        </form>
      ) : (
        <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (!busy && code.length >= 6) void verify(); }}>
          <div className="field">
            <label htmlFor="login-code">6-digit code</label>
            <input id="login-code" className="input code-input" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={10}
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-describedby="login-code-help" />
            <span id="login-code-help" className="faint" style={{ fontSize: 13 }}>Got a link instead? Opening it in this browser signs you in too.</span>
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy || code.length < 6}>{busy ? 'Checking…' : 'Sign in'}</button>
          <div className="login-row">
            <button type="button" className="mod-link" onClick={() => { setStep('email'); setCode(''); setNote(null); }}>Use a different email</button>
            <button type="button" className="mod-link" disabled={busy || resendIn > 0} onClick={() => void sendCode()}>
              {resendIn > 0 ? `Resend in ${resendIn}s` : 'Resend code'}
            </button>
          </div>
        </form>
      )}
      {note && <div className={`notice${note.kind === 'ok' ? ' ok' : note.kind === 'err' ? ' err' : ''}`} role={note.kind === 'err' ? 'alert' : 'status'}>{note.text}</div>}
      <p className="faint" style={{ margin: 0, fontSize: 12.5 }}>
        By continuing you agree to the <Link href="/terms">Terms</Link> and <Link href="/guidelines">Community Guidelines</Link>, and confirm you’ve read the <Link href="/privacy">Privacy Policy</Link>.
      </p>
    </Card>
  );
}

function Card({ eyebrow, title, children }: { eyebrow: string; title: string; children: React.ReactNode }) {
  return (
    <div className="glass form-card login-card">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      {children}
    </div>
  );
}

function ProfileSetup({ sb, profile, onDone, onBlocked, onSignOut }: {
  sb: SupabaseClient;
  profile: OwnProfile;
  onDone: () => void;
  onBlocked: (message: string) => void;
  onSignOut: () => void;
}) {
  const [handle, setHandle] = useState(profile.handle);
  const [name, setName] = useState(profile.display_name);
  const [birthdate, setBirthdate] = useState('');
  const [topics, setTopics] = useState<string[]>(profile.topics ?? []);
  const [check, setCheck] = useState<HandleCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);

  const formatProblem = handleFormatProblem(handle);
  const unchanged = handle === profile.handle;

  // Live availability (debounced). Your current username is always yours to keep.
  useEffect(() => {
    if (formatProblem || unchanged) { setCheck(null); setChecking(false); return; }
    const id = ++seq.current;
    setChecking(true);
    const t = setTimeout(() => {
      void sb.rpc('check_handle', { p_handle: handle }).then(({ data, error: e }) => {
        if (id !== seq.current) return;
        setChecking(false);
        setCheck(e ? null : (data as HandleCheck));
      });
    }, 400);
    return () => clearTimeout(t);
  }, [formatProblem, handle, sb, unchanged]);

  const handleNote = formatProblem
    ?? (unchanged ? null : checking ? 'Checking…' : check && !check.available ? check.reason : check?.available ? 'Available' : null);
  const handleOk = !formatProblem && (unchanged || check?.available === true);
  const dobProblem = birthdate ? birthdateProblem(birthdate) : null;
  const canSubmit = handleOk && !birthdateProblem(birthdate) && !busy;

  const submit = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await sb.rpc('complete_onboarding', {
      p_handle: handle, p_display_name: name.trim(), p_topics: topics, p_birthdate: birthdate,
    });
    setBusy(false);
    const res = data as { ok?: boolean; code?: string; error?: string } | null;
    if (res?.code === 'underage') { onBlocked(res.error ?? 'You need to be 13 or older to use Poddn.'); return; }
    if (e || !res?.ok) { setError(e?.message ?? res?.error ?? 'That didn’t save. Try again.'); return; }
    onDone();
  };

  const toggleTopic = (slug: string) =>
    setTopics((t) => (t.includes(slug) ? t.filter((x) => x !== slug) : t.length >= MAX_TOPICS ? t : [...t, slug]));

  return (
    <div className="glass form-card login-card login-card-wide">
      <span className="eyebrow">Almost there</span>
      <h1>Set up your profile</h1>
      <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (canSubmit) void submit(); }}>
        <div className="field">
          <label htmlFor="setup-handle">Username</label>
          <div className="handle-input">
            <span aria-hidden>@</span>
            <input id="setup-handle" className="input" autoComplete="username" spellCheck={false} value={handle}
              onChange={(e) => setHandle(normalizeHandle(e.target.value))} aria-describedby="setup-handle-note" />
          </div>
          <span id="setup-handle-note" className={`faint handle-note${handleOk && !unchanged ? ' ok' : handleNote && !handleOk ? ' bad' : ''}`}>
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
        <div className="field">
          <label htmlFor="setup-name">Display name</label>
          <input id="setup-name" className="input" autoComplete="name" maxLength={50} value={name} onChange={(e) => setName(e.target.value)} placeholder="How your name appears" />
        </div>
        <div className="field">
          <label htmlFor="setup-dob">Date of birth</label>
          <input id="setup-dob" className="input" type="date" value={birthdate} max={new Date().toISOString().slice(0, 10)}
            onChange={(e) => setBirthdate(e.target.value)} aria-describedby="setup-dob-note" />
          <span id="setup-dob-note" className={`faint handle-note${dobProblem ? ' bad' : ''}`}>
            {dobProblem ?? 'Never shown on your profile. It can’t be changed later.'}
          </span>
        </div>
        <fieldset className="field topics-field">
          <legend>What do you want to hear? <span className="faint">(optional, up to {MAX_TOPICS})</span></legend>
          <div className="chips">
            {TOPICS.map((t) => (
              <button key={t.slug} type="button" className={`pill${topics.includes(t.slug) ? ' active' : ''}`}
                aria-pressed={topics.includes(t.slug)} onClick={() => toggleTopic(t.slug)}>
                {t.name}
              </button>
            ))}
          </div>
        </fieldset>
        <button type="submit" className="btn btn-primary" disabled={!canSubmit}>{busy ? 'Saving…' : 'Finish'}</button>
        {error && <div className="notice err" role="alert">{error}</div>}
        <button type="button" className="mod-link" onClick={onSignOut}>Sign out</button>
      </form>
    </div>
  );
}

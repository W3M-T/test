'use client';
/**
 * Reusable email one-time-code sign-in (same flow as /link): email → 6-digit code → session.
 * Calls onSignedIn once a session exists (immediately if one already does).
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

export function EmailSignIn({
  sb, onSignedIn, intro, cta = 'Send sign-in code', allowCreate = false,
}: {
  sb: SupabaseClient;
  onSignedIn: (user: User) => void;
  intro?: string;
  cta?: string;
  /** Account pages and the mod console must not create new accounts. */
  allowCreate?: boolean;
}) {
  const [step, setStep] = useState<'loading' | 'email' | 'otp'>('loading');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void sb.auth.getUser().then(({ data }) => {
      if (data.user) onSignedIn(data.user);
      else setStep('email');
    });
  }, [sb, onSignedIn]);

  const send = async () => {
    setBusy(true);
    setError(null);
    const { error: e } = await sb.auth.signInWithOtp({ email: email.trim(), options: { shouldCreateUser: allowCreate } });
    setBusy(false);
    if (e) setError(e.message);
    else setStep('otp');
  };
  const verify = async () => {
    setBusy(true);
    setError(null);
    const { data, error: e } = await sb.auth.verifyOtp({ email: email.trim(), token: otp.trim(), type: 'email' });
    setBusy(false);
    if (e || !data.user) setError(e?.message ?? 'That code didn’t work.');
    else onSignedIn(data.user);
  };

  if (step === 'loading') return <p className="muted">Checking your session…</p>;
  return (
    <>
      {step === 'email' ? (
        <>
          {intro && <p className="muted" style={{ margin: 0 }}>{intro}</p>}
          <div className="field">
            <label htmlFor="signin-email">Email</label>
            <input id="signin-email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
          </div>
          <button className="btn btn-primary" disabled={busy || !email.includes('@')} onClick={send}>{busy ? 'Sending…' : cta}</button>
        </>
      ) : (
        <>
          <p className="muted" style={{ margin: 0 }}>We sent a 6-digit code to <b>{email.trim()}</b>.</p>
          <div className="field">
            <label htmlFor="signin-otp">Code from your email</label>
            <input id="signin-otp" className="input code-input" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
          </div>
          <button className="btn btn-primary" disabled={busy || otp.length !== 6} onClick={verify}>{busy ? 'Checking…' : 'Sign in'}</button>
          <button className="btn btn-glass btn-sm" onClick={() => { setStep('email'); setOtp(''); }}>Use a different email</button>
        </>
      )}
      {error && <div className="notice err" role="alert">{error}</div>}
    </>
  );
}

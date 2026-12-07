'use client';
/** Email-or-username + password. Used by /login, /link, account pages and the mod console. */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import Link from 'next/link';
import { useState } from 'react';
import { forgotHref, signupHref } from '@/lib/auth';
import { passwordSignIn } from '@/lib/auth-client';
import { NoteView, PasswordField, type Note } from './AuthBits';
import { GoogleButton } from './GoogleButton';

export function PasswordSignIn({ sb, onSignedIn, next, intro, allowSignup = true, initialNote = null, google = true, googlePrecheck }: {
  sb: SupabaseClient;
  onSignedIn: (user: User) => void;
  /** Where "Forgot password?" and "Create an account" bring people back to. */
  next?: string | null;
  intro?: React.ReactNode;
  allowSignup?: boolean;
  initialNote?: Note;
  /** Offer "Continue with Google" (when it's switched on for the deployment). */
  google?: boolean;
  /** Checked with Google's token before signing in (WWTB: only existing accounts). */
  googlePrecheck?: (idToken: string) => Promise<string | null>;
}) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>(initialNote);
  const ready = identifier.trim().length >= 3 && password.length > 0 && !busy;

  const submit = async () => {
    setBusy(true);
    setNote(null);
    const res = await passwordSignIn(sb, identifier, password);
    setBusy(false);
    if (res.ok) { onSignedIn(res.user); return; }
    setNote({
      kind: 'err',
      text: res.code === 'unconfirmed'
        ? <>Confirm your email first. <Link href={signupHref(next)}>Sign up again</Link> with the same email to get a new code.</>
        : res.error,
    });
  };

  return (
    <form className="login-form" onSubmit={(e) => { e.preventDefault(); if (ready) void submit(); }}>
      {intro && <p className="muted" style={{ margin: 0 }}>{intro}</p>}
      <div className="field">
        <label htmlFor="signin-id">Email or username</label>
        <input id="signin-id" className="input" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus
          value={identifier} onChange={(e) => setIdentifier(e.target.value)} placeholder="you@example.com or @name" />
      </div>
      <PasswordField id="signin-password" label="Password" value={password} onChange={setPassword} autoComplete="current-password"
        hint={<Link href={forgotHref(next)}>Forgot password?</Link>} />
      <button type="submit" className="btn btn-primary" disabled={!ready}>{busy ? 'Logging in…' : 'Log in'}</button>
      <NoteView note={note} />
      {google && <GoogleButton sb={sb} onSignedIn={onSignedIn} text="continue_with" precheck={googlePrecheck} onError={(m) => setNote({ kind: 'err', text: m })} />}
      {allowSignup && (
        <p className="muted auth-switch">New to Poddn? <Link href={signupHref(next)}>Create an account</Link></p>
      )}
    </form>
  );
}

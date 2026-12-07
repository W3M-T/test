'use client';
/**
 * Log-in panel for pages that need an existing account (account pages, the mod console).
 * Calls onSignedIn once a session exists (immediately if one already does).
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import { PasswordSignIn } from '@/components/auth/PasswordSignIn';

export function SignInPanel({ sb, onSignedIn, intro, allowSignup = false, google = false, finishSetup = false, googlePrecheck }: {
  sb: SupabaseClient;
  onSignedIn: (user: User) => void;
  intro?: string;
  allowSignup?: boolean;
  /** Offer "Continue with Google" (staff consoles leave it off). */
  google?: boolean;
  /** See PasswordSignIn: unfinished accounts go to /login to finish setup first. */
  finishSetup?: boolean;
  googlePrecheck?: (idToken: string) => Promise<string | null>;
}) {
  const [checking, setChecking] = useState(true);
  const [here, setHere] = useState<string | null>(null);

  useEffect(() => {
    setHere(window.location.pathname + window.location.search);
    void sb.auth.getUser().then(({ data }) => {
      if (data.user) onSignedIn(data.user);
      else setChecking(false);
    });
  }, [sb, onSignedIn]);

  if (checking) return <p className="muted">Checking your session…</p>;
  return <PasswordSignIn sb={sb} onSignedIn={onSignedIn} intro={intro} next={here} allowSignup={allowSignup} google={google} finishSetup={finishSetup} googlePrecheck={googlePrecheck} />;
}

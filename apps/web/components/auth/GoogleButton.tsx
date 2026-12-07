'use client';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { googleClientId, loadGsi, makeNonce } from '@/lib/google-auth';

/**
 * Google's own "Continue with Google" button (Google Identity Services). The ID token it returns
 * is verified by Supabase; then onSignedIn runs like any other sign-in. `beforeSignIn` runs
 * first (WWTB keeps the team code there so it's redeemed straight after).
 */
export function GoogleButton({ sb, onSignedIn, text = 'continue_with', theme = 'filled_black', beforeSignIn, precheck, onError }: {
  sb: SupabaseClient | null;
  onSignedIn: (u: User) => void;
  text?: 'continue_with' | 'signin_with' | 'signup_with';
  theme?: 'outline' | 'filled_black' | 'filled_blue';
  beforeSignIn?: () => void;
  /** Runs with Google's token before Supabase sees it; a message stops the sign-in (nothing is created). */
  precheck?: (idToken: string) => Promise<string | null>;
  onError?: (message: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  const clientId = googleClientId();
  // Latest callbacks without re-rendering Google's button.
  const cb = useRef({ onSignedIn, beforeSignIn, precheck, onError });
  cb.current = { onSignedIn, beforeSignIn, precheck, onError };

  useEffect(() => {
    if (!clientId || !sb || !box.current) return;
    let alive = true;
    void (async () => {
      try {
        const [gsi, nonce] = await Promise.all([loadGsi(), makeNonce()]);
        if (!alive || !box.current) return;
        gsi.accounts.id.initialize({
          client_id: clientId,
          nonce: nonce.hashed,
          itp_support: true,
          use_fedcm_for_button: true,
          callback: async ({ credential }) => {
            if (!credential) return;
            setBusy(true);
            const stop = cb.current.precheck ? await cb.current.precheck(credential) : null;
            if (stop) {
              setBusy(false);
              cb.current.onError?.(stop);
              return;
            }
            cb.current.beforeSignIn?.();
            const { data, error } = await sb.auth.signInWithIdToken({ provider: 'google', token: credential, nonce: nonce.raw });
            setBusy(false);
            if (error || !data.user) cb.current.onError?.(error?.message ?? 'Google sign-in didn’t work. Try again.');
            else cb.current.onSignedIn(data.user);
          },
        });
        gsi.accounts.id.renderButton(box.current, {
          theme,
          size: 'large',
          text,
          shape: 'pill',
          logo_alignment: 'center',
          width: Math.min(400, Math.max(240, box.current.clientWidth || 320)),
        });
      } catch (e) {
        cb.current.onError?.((e as Error).message);
      }
    })();
    return () => {
      alive = false;
    };
  }, [clientId, sb, text, theme]);

  if (!clientId || !sb) return null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, width: '100%' }}>
      {/* Poddn pages are color-scheme: dark; Google's frame is light, and a scheme mismatch makes the
          browser paint the frame on an opaque white backdrop. Matching it keeps the frame transparent. */}
      <div ref={box} style={{ width: '100%', display: 'flex', justifyContent: 'center', minHeight: 44, colorScheme: 'light' }} aria-busy={busy || undefined} />
      {busy ? <span className="muted" style={{ fontSize: 13 }}>Signing in with Google…</span> : null}
    </div>
  );
}

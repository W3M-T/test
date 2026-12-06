'use client';
/**
 * WWTB sign-in gate. Signed-out visitors see only the sign-in card (no topics, names or times are
 * in the page; the data comes from RPCs that check the roster on every call). People sign in with
 * their Poddn account; the database says whether that account is on the team.
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { type ReactNode, useCallback, useMemo, useState } from 'react';
import { SignInPanel } from '@/components/SignInPanel';
import { browserSupabase } from '@/lib/client-data';
import { createWwtbApi } from '@/lib/wwtb/api';
import { errorText, WwtbContext, type WwtbCtx } from './context';
import { Logo } from './icons';

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="pd center" style={{ gap: 24, padding: '32px 16px' }}>
      <div style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14, textAlign: 'center' }}>
          <Logo height={64} />
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <span className="eb">WWTB</span>
            <span style={{ fontSize: 24, fontWeight: 800, letterSpacing: '-.03em', lineHeight: 1.1 }}>What We Talkn About</span>
          </div>
        </div>
        <div className="gl wwtb-signin" style={{ width: '100%', padding: '24px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {children}
        </div>
        <p className="t3" style={{ fontSize: 14, textAlign: 'center' }}>
          Team only. Ask the admin to add your Poddn account to the roster.
        </p>
      </div>
    </div>
  );
}

export function SignInCard({ sb, onSignedIn }: { sb: SupabaseClient | null; onSignedIn: (u: User) => void }) {
  return (
    <Card>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h1 className="h1">Sign in</h1>
        <p className="ds">Use your Poddn account.</p>
      </div>
      {sb ? <SignInPanel sb={sb} onSignedIn={onSignedIn} /> : <div className="nt err">Supabase isn’t configured for this deployment.</div>}
    </Card>
  );
}

export function WwtbGate({ base, children }: { base: string; children: ReactNode }) {
  const sb = browserSupabase();
  const api = useMemo(() => (sb ? createWwtbApi(sb) : null), [sb]);
  const [phase, setPhase] = useState<'auth' | 'checking' | 'denied' | 'ready' | 'error'>('auth');
  const [ctx, setCtx] = useState<WwtbCtx | null>(null);
  const [who, setWho] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const signOut = useCallback(() => {
    void sb?.auth.signOut().then(() => window.location.assign(base || '/'));
  }, [sb, base]);

  const onSignedIn = useCallback(
    (u: User) => {
      if (!api) return;
      setWho(u.email ?? null);
      setPhase('checking');
      api
        .me()
        .then((me) => {
          if (!me.allowed) return setPhase('denied');
          setCtx({
            api,
            base,
            signOut,
            me: { memberId: me.member_id ?? null, name: me.name ?? 'Admin', hue: me.hue ?? null, isAdmin: !!me.is_admin, email: u.email ?? null },
          });
          setPhase('ready');
        })
        .catch((e) => {
          setError(errorText(e));
          setPhase('error');
        });
    },
    [api, base, signOut],
  );

  if (phase === 'ready' && ctx) return <WwtbContext.Provider value={ctx}>{children}</WwtbContext.Provider>;
  if (phase === 'auth') return <SignInCard sb={sb} onSignedIn={onSignedIn} />;
  return (
    <Card>
      {phase === 'checking' ? <p className="ds">Checking the roster…</p> : null}
      {phase === 'denied' ? (
        <>
          <h1 className="h1">Not on the team</h1>
          <p className="ds">
            You’re signed in{who ? ` as ${who}` : ''}, but this account isn’t on the WWTB roster. Ask the admin to add it.
          </p>
          <button type="button" className="btn bg bw" onClick={signOut}>
            Sign out
          </button>
        </>
      ) : null}
      {phase === 'error' ? (
        <>
          <div role="alert" className="nt err">
            {error}
          </div>
          <button type="button" className="btn bg bw" onClick={() => window.location.reload()}>
            Try again
          </button>
        </>
      ) : null}
    </Card>
  );
}

'use client';
/**
 * WWTB sign-in gate. Signed-out visitors see only the sign-in card (no board name, topics, names or
 * times are in the page; the data comes from RPCs that check the roster on every call). People sign in, or
 * create a Poddn account, right here; the database says whether that account is on the team.
 *
 * Team codes: the admin gives each person their own code (or the link wwtb.poddn.com/?code=…).
 * New people join with the code, their email and a password: the code stands in for the emailed
 * confirmation code, so the account is created confirmed and linked to their roster row at once
 * (POST /api/auth/wwtb-join). People who already have a Poddn account sign in and enter the code.
 */
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GoogleButton } from '@/components/auth/GoogleButton';
import { SignInPanel } from '@/components/SignInPanel';
import { postJson } from '@/lib/auth-client';
import { createWwtbApi, type WwtbApi } from '@/lib/wwtb/api';
import { appUser, closeApp, isEmbedded, wwtbSupabase } from '@/lib/wwtb/embedded';
import { errorText, WwtbContext, type WwtbCtx } from './context';

const CODE_KEY = 'wwtb-team-code';

/** "abcd efgh" → "ABCD-EFGH". Leaves anything that isn't 8 letters/digits as typed (the database decides). */
export function formatCode(raw: string): string {
  const s = raw.toUpperCase().replace(/[\s-]/g, '');
  return /^[0-9A-Z]{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4)}` : raw.trim();
}

function readStoredCode(): string {
  try {
    return localStorage.getItem(CODE_KEY) ?? '';
  } catch {
    return '';
  }
}
function storeCode(code: string | null) {
  try {
    if (code) localStorage.setItem(CODE_KEY, code);
    else {
      localStorage.removeItem(CODE_KEY);
      sessionStorage.removeItem(CODE_KEY);
    }
  } catch {
    // storage blocked: the code can still be typed after signing in
  }
}

/** A ?code=… in the address is saved and then removed from the address bar. */
function takeCodeFromUrl(): string {
  try {
    const url = new URL(window.location.href);
    const code = url.searchParams.get('code');
    if (!code) return '';
    url.searchParams.delete('code');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    const c = formatCode(code);
    storeCode(c);
    return c;
  } catch {
    return '';
  }
}

/**
 * "Continue with Google" on the sign-in card is for people who already have a Poddn account: a
 * Google login with no account is stopped here instead of being signed up, and pointed to joining
 * with a code (where Google is offered too). This keeps the page honest; access itself is decided
 * by the database (the roster), whatever account someone has.
 */
export async function existingAccountOnly(idToken: string): Promise<string | null> {
  const res = await postJson('/api/auth/wwtb-join', { step: 'google', idToken });
  return res.ok ? null : (res.error ?? 'Google sign-in didn’t work. Try again.');
}

function Card({ children }: { children: ReactNode }) {
  return (
    <div className="pd center" style={{ gap: 24, padding: '32px 16px' }}>
      <div style={{ width: '100%', maxWidth: 420, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 24 }}>
        <div className="gl wwtb-signin" style={{ width: '100%', padding: '24px 20px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          {children}
        </div>
      </div>
    </div>
  );
}

function CodeSaved({ code }: { code: string }) {
  if (!code) return null;
  return (
    <div className="nt" role="status">
      Team code <b>{code}</b> is saved. Sign in with your Poddn account to use it.
    </div>
  );
}

export function SignInCard({ sb, onSignedIn, code = '', onCreate }: { sb: SupabaseClient | null; onSignedIn: (u: User) => void; code?: string; onCreate?: () => void }) {
  return (
    <Card>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h1 className="h1">Sign in</h1>
        <p className="ds">Use your Poddn account.</p>
      </div>
      <CodeSaved code={code} />
      {sb ? <SignInPanel sb={sb} onSignedIn={onSignedIn} google googlePrecheck={existingAccountOnly} /> : <div className="nt err">Supabase isn’t configured for this deployment.</div>}
      {sb && onCreate ? (
        <p className="t3" style={{ fontSize: 14, textAlign: 'center', margin: 0 }}>
          Have a team code?{' '}
          <button type="button" className="lk" style={{ display: 'inline', minHeight: 0, padding: 0, background: 'none', border: 0, cursor: 'pointer' }} onClick={onCreate}>
            Join here
          </button>
        </p>
      ) : null}
    </Card>
  );
}

/** Joining with a team code: check the code, then email, username and password. No email code. */
export function JoinForm({ sb, initialCode = '', onJoined, onBack }: {
  sb: SupabaseClient | null;
  initialCode?: string;
  onJoined: (u: User) => void;
  onBack: () => void;
}) {
  const [code, setCode] = useState(initialCode);
  const [name, setName] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [field, setField] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** Email + password: the address the 6-digit code went to (then the code is entered here). */
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [otp, setOtp] = useState('');

  const problem = (res: { error?: string; field?: string; suggestions?: string[] }) => {
    setField(res.field ?? null);
    if (res.field === 'code') setName(null);
    const tip = Array.isArray(res.suggestions) && res.suggestions.length ? ` Try @${res.suggestions[0]}.` : '';
    return (res.error ?? 'That didn’t work. Try again.') + tip;
  };

  const check = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    const res = await postJson('/api/auth/wwtb-join', { step: 'check', code: formatCode(code) });
    setBusy(false);
    if (!res.ok) return setError(res.error ?? 'That code doesn’t work.');
    setName(String(res.name ?? ''));
    setHandle(String(res.handle ?? ''));
  };

  // Email + password: an unconfirmed account and an emailed 6-digit code. The team code waits in
  // this browser; once the email code is confirmed and they're signed in, the gate redeems it.
  const join = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    setField(null);
    const res = await postJson('/api/auth/wwtb-join', { step: 'join', code: formatCode(code), email, password, handle });
    setBusy(false);
    if (!res.ok) return setError(problem(res));
    storeCode(formatCode(code));
    setSentTo(String(res.email ?? email.trim().toLowerCase()));
  };

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sb || !sentTo) return;
    setBusy(true);
    setError(null);
    const { data, error: err } = await sb.auth.verifyOtp({ email: sentTo, token: otp.trim(), type: 'signup' });
    if (err || !data.user) {
      setBusy(false);
      return setError(err?.message && /expired|invalid/i.test(err.message) ? 'That code is wrong or has expired. Check the latest email.' : (err?.message ?? 'That code didn’t work.'));
    }
    onJoined(data.user);
  };

  return (
    <Card>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h1 className="h1">{name ? `Hi ${name}` : 'Join with your team code'}</h1>
        <p className="ds">{name ? 'Your code works. Join with Google, or with your email and a password.' : 'Enter the code the admin sent you.'}</p>
      </div>
      {error ? (
        <div role="alert" className="nt err">
          {error}
        </div>
      ) : null}
      {!name ? (
        <form onSubmit={check} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="fld">
            <label htmlFor="join-code">Team code</label>
            <input id="join-code" className="in" type="text" autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX" maxLength={20} required value={code} onChange={(e) => setCode(e.target.value)} style={{ letterSpacing: '.12em', fontWeight: 700 }} />
          </div>
          <button type="submit" className="btn bp bw" disabled={busy || !code.trim() || !sb}>
            {busy ? 'Checking…' : 'Continue'}
          </button>
        </form>
      ) : sentTo ? (
        <form onSubmit={confirm} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <p className="ds" style={{ margin: 0 }}>
            We emailed a 6-digit code to <b>{sentTo}</b>. Enter it to confirm your email and join the board.
          </p>
          <div className="fld">
            <label htmlFor="join-otp">Email code</label>
            <input id="join-otp" className="in" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={10} required value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} style={{ letterSpacing: '.3em', fontWeight: 700 }} />
          </div>
          <button type="submit" className="btn bp bw" disabled={busy || otp.length < 6 || !sb}>
            {busy ? 'Checking…' : 'Confirm and join'}
          </button>
          <button type="button" className="btn bg bw" disabled={busy || !sb} onClick={() => { setOtp(''); void join(); }}>
            Email me a new code
          </button>
          <button type="button" className="btn bg bw" onClick={() => { setSentTo(null); setOtp(''); }}>
            Use a different email
          </button>
        </form>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="fld">
            <label htmlFor="join-handle">Username</label>
            <input id="join-handle" className="in" type="text" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={24} value={handle} onChange={(e) => setHandle(e.target.value)} aria-invalid={field === 'handle' || undefined} />
            <span className="t3" style={{ fontSize: 13 }}>Your Poddn username. You can keep this one.</span>
          </div>
          <GoogleButton
            sb={sb}
            text="signup_with"
            // The server checks the code and the Google login, creates the account with the username
            // above and links it to the roster row (or removes it again); then this signs in.
            precheck={async (idToken) => {
              setError(null);
              const res = await postJson('/api/auth/wwtb-join', { step: 'join-google', code: formatCode(code), idToken, handle });
              if (res.ok) {
                storeCode(null);
                return null;
              }
              return problem(res);
            }}
            onSignedIn={onJoined}
            onError={setError}
          />
          <span className="t3" style={{ fontSize: 13, textAlign: 'center' }}>or use your email</span>
          <form onSubmit={join} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="fld">
              <label htmlFor="join-email">Email</label>
              <input id="join-email" className="in" type="email" autoComplete="email" required maxLength={254} placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={field === 'email' || undefined} />
            </div>
            <div className="fld">
              <label htmlFor="join-password">Password</label>
              <div style={{ position: 'relative' }}>
                <input id="join-password" className="in" type={show ? 'text' : 'password'} autoComplete="new-password" required minLength={8} maxLength={200} value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={field === 'password' || undefined} style={{ width: '100%', paddingRight: 64 }} />
                <button type="button" className="lk" onClick={() => setShow(!show)} style={{ position: 'absolute', right: 12, top: 0, bottom: 0, minHeight: 0, background: 'none', border: 0, cursor: 'pointer', color: 'rgba(255,255,255,.76)' }}>
                  {show ? 'Hide' : 'Show'}
                </button>
              </div>
              <span className="t3" style={{ fontSize: 13 }}>At least 8 characters. We’ll email you a code to confirm it’s your address.</span>
            </div>
            <button type="submit" className="btn bg bw" disabled={busy || !sb}>
              {busy ? 'Sending code…' : 'Email me a code'}
            </button>
          </form>
          <p className="t3" style={{ fontSize: 12.5, margin: 0, textAlign: 'center' }}>
            This creates your Poddn account. By joining you agree to Poddn’s <a href="https://poddn.com/terms" target="_blank" rel="noreferrer">Terms</a> and{' '}
            <a href="https://poddn.com/privacy" target="_blank" rel="noreferrer">Privacy Policy</a>.
          </p>
        </div>
      )}
      <button type="button" className="btn bg bw" onClick={onBack}>
        I already have a Poddn account
      </button>
    </Card>
  );
}

/**
 * For a signed-in account that isn't on the roster: enter the team code from the admin. With
 * `confirm`, a code saved in this browser (from a ?code= link) is shown for the person to confirm
 * first: a code links whichever account redeems it to that roster row, and only once.
 */
export function CodeForm({ who, initial = '', error: initialError = null, confirm = false, onRedeem, onSignOut }: {
  who: string | null;
  initial?: string;
  error?: string | null;
  confirm?: boolean;
  onRedeem: (code: string) => Promise<string | null>;
  onSignOut: () => void;
}) {
  const [code, setCode] = useState(initial);
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await onRedeem(code);
    if (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h1 className="h1">{confirm && initial ? 'Use your team code?' : 'Enter your team code'}</h1>
        {confirm && initial ? (
          <p className="ds">
            You’re signed in{who ? ` as ${who}` : ''}. Join the board with team code <b>{initial}</b> as this account? A code can only be used once.
          </p>
        ) : (
          <p className="ds">You’re signed in{who ? ` as ${who}` : ''}. Enter the code the admin gave you to join the board.</p>
        )}
      </div>
      <form onSubmit={submit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {error ? (
          <div role="alert" className="nt err">
            {error}
          </div>
        ) : null}
        <div className="fld">
          <label htmlFor="team-code">Team code</label>
          <input
            id="team-code"
            name="code"
            className="in"
            type="text"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="XXXX-XXXX"
            maxLength={20}
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            style={{ letterSpacing: '.12em', fontWeight: 700 }}
          />
        </div>
        <button type="submit" className="btn bp bw" disabled={busy || !code.trim()}>
          {busy ? 'Checking…' : confirm && initial ? 'Yes, join the board' : 'Join the board'}
        </button>
      </form>
      <button type="button" className="btn bg bw" onClick={onSignOut}>
        {isEmbedded() ? 'Back to Poddn' : 'Use a different account'}
      </button>
    </>
  );
}

export function WwtbGate({ base, children }: { base: string; children: ReactNode }) {
  const sb = wwtbSupabase();
  const api = useMemo(() => (sb ? createWwtbApi(sb) : null), [sb]);
  // 'boot' until mounted: inside the Poddn app there is no sign-in card at all (see embedded.ts).
  const [phase, setPhase] = useState<'boot' | 'auth' | 'join' | 'checking' | 'denied' | 'ready' | 'error'>('boot');
  const [ctx, setCtx] = useState<WwtbCtx | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [code, setCode] = useState('');
  const [codeError, setCodeError] = useState<string | null>(null);
  /** A saved code is waiting for the signed-in person to confirm it (see CodeForm). */
  const [confirmCode, setConfirmCode] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [fromLink, setFromLink] = useState(false);
  useEffect(() => {
    // Reading the saved code / the address bar once after mount.
    const linked = takeCodeFromUrl();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCode(linked || readStoredCode());
    setFromLink(!!linked);
  }, []);

  // Opened from a team-code link and not signed in: go straight to joining.
  useEffect(() => {
    if (!fromLink || !sb) return;
    void sb.auth.getUser().then(({ data }) => {
      if (!data.user) setPhase((p) => (p === 'auth' ? 'join' : p));
    });
  }, [fromLink, sb]);

  const signOut = useCallback(() => {
    // Inside the Poddn app, signing out is the app's job: this just goes back to Poddn.
    if (isEmbedded()) return closeApp();
    // A team code is personal: don't leave it in the browser for the next person to sign in.
    storeCode(null);
    void sb?.auth.signOut().then(() => window.location.assign(base || '/'));
  }, [sb, base]);

  const enter = useCallback(
    async (a: WwtbApi, u: User): Promise<boolean> => {
      const me = await a.me();
      if (!me.allowed) return false;
      storeCode(null);
      setCtx({
        api: a,
        base,
        signOut,
        me: { memberId: me.member_id ?? null, name: me.name ?? 'Admin', hue: me.hue ?? null, isAdmin: !!me.is_admin, email: u.email ?? null },
      });
      setPhase('ready');
      return true;
    },
    [base, signOut],
  );

  /**
   * After signing in. A saved team code is redeemed straight away only right after joining with
   * it (JoinForm: the person just typed that code to make this account); after a plain sign-in it
   * is shown for them to confirm, so a code saved from a link isn't spent on whoever signs in.
   */
  const afterSignIn = useCallback(
    (u: User, justJoined: boolean) => {
      if (!api) return;
      setUser(u);
      setPhase('checking');
      void (async () => {
        try {
          if (await enter(api, u)) return;
          const saved = readStoredCode();
          if (saved && justJoined) {
            const r = await api.redeemCode(saved);
            if (r.ok && (await enter(api, u))) return;
            if (!r.ok) {
              storeCode(null);
              setCodeError(r.error ?? null);
            }
          } else if (saved) {
            setCode(saved);
            setConfirmCode(true);
          }
          setPhase('denied');
        } catch (e) {
          setError(errorText(e));
          setPhase('error');
        }
      })();
    },
    [api, enter],
  );
  const onSignedIn = useCallback((u: User) => afterSignIn(u, false), [afterSignIn]);

  // Mounted: in the Poddn app, go straight in with the app's account; on the web, show sign-in.
  const booted = useRef(false);
  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    if (!isEmbedded()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPhase((p) => (p === 'boot' ? 'auth' : p));
      return;
    }
    const u = appUser();
    if (!u || !api) {
      setError('Open WWTB again from the Poddn app.');
      setPhase('error');
      return;
    }
    afterSignIn({ id: u.id, email: u.email ?? undefined } as User, false);
  }, [api, afterSignIn]);
  const onJoined = useCallback((u: User) => afterSignIn(u, true), [afterSignIn]);

  const redeem = useCallback(
    async (typed: string): Promise<string | null> => {
      if (!api || !user) return 'Sign in first.';
      try {
        const r = await api.redeemCode(formatCode(typed));
        if (!r.ok) {
          setConfirmCode(false);
          return r.error ?? 'That code doesn’t work.';
        }
        if (await enter(api, user)) return null;
        return 'That code worked, but the board didn’t open. Reload the page.';
      } catch (e) {
        return errorText(e);
      }
    },
    [api, user, enter],
  );

  if (phase === 'ready' && ctx) return <WwtbContext.Provider value={ctx}>{children}</WwtbContext.Provider>;
  if (phase === 'boot') return <div className="pd center" aria-busy="true" />;
  if (phase === 'auth') return <SignInCard sb={sb} onSignedIn={onSignedIn} code={code} onCreate={() => setPhase('join')} />;
  if (phase === 'join') return <JoinForm key={code} sb={sb} initialCode={code} onJoined={onJoined} onBack={() => setPhase('auth')} />;
  return (
    <Card>
      {phase === 'checking' ? <p className="ds">Checking the roster…</p> : null}
      {phase === 'denied' ? <CodeForm who={user?.email ?? null} initial={code} error={codeError} confirm={confirmCode} onRedeem={redeem} onSignOut={signOut} /> : null}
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

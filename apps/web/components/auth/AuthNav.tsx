'use client';
/** Header account state: "Log in" / "Sign up" when signed out, an @handle menu when signed in. */
import type { Session } from '@supabase/supabase-js';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { fetchOwnHandle } from '@/lib/account';
import { loginHref, signupHref } from '@/lib/auth';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { clearDraft } from '@/lib/drafts';
import { useWwtbMember, WWTB_URL } from '@/lib/wwtb-link';

type State = { status: 'loading' } | { status: 'out' } | { status: 'in'; id: string; email: string | null; handle: string | null };

export function AuthNav({ variant = 'site' }: { variant?: 'site' | 'listener' }) {
  const sb = clientIsDemo ? null : browserSupabase();
  const [state, setState] = useState<State>({ status: 'loading' });
  const [here, setHere] = useState('');
  const menu = useRef<HTMLDetailsElement>(null);
  const wwtb = useWwtbMember(sb, state.status === 'in' ? state.id : null);

  useEffect(() => {
    setHere(window.location.pathname + window.location.search);
    if (!sb) return;
    let alive = true;
    const apply = (session: Session | null) => {
      if (!alive) return;
      if (!session?.user) { setState({ status: 'out' }); return; }
      const { id, email } = session.user;
      setState((s) => ({ status: 'in', id, email: email ?? null, handle: s.status === 'in' && s.id === id ? s.handle : null }));
      void fetchOwnHandle(sb, id).then((handle) => {
        if (alive) setState({ status: 'in', id, email: email ?? null, handle });
      });
    };
    void sb.auth.getSession().then(({ data }) => apply(data.session));
    const { data: sub } = sb.auth.onAuthStateChange((_event, session) => apply(session));
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [sb]);

  // Close the menu on outside click / Escape.
  useEffect(() => {
    const close = (e: Event) => {
      const el = menu.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !el.contains(e.target as Node)) el.open = false;
    };
    document.addEventListener('click', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', close); };
  }, []);

  if (!sb) return variant === 'site' ? <Link href="/link">Pair a device</Link> : null;
  if (state.status === 'loading') return <span className="auth-placeholder" aria-hidden />;
  if (state.status === 'out') {
    if (variant === 'listener') return <Link href={loginHref(here)} className="btn btn-glass btn-sm auth-signin">Log in</Link>;
    return (
      <>
        <Link href={loginHref(here)} className="auth-signin">Log in</Link>
        <Link href={signupHref(here)} className="auth-signin hide-sm">Sign up</Link>
      </>
    );
  }

  const label = state.handle ? `@${state.handle}` : state.email ?? 'Account';
  const initial = (state.handle ?? state.email ?? '?').charAt(0).toUpperCase();
  return (
    <details className={`auth-menu auth-menu-${variant}`} ref={menu}>
      <summary aria-label={`Account menu for ${label}`}>
        <span className="auth-avatar" aria-hidden>{initial}</span>
        <span className="auth-label">{label}</span>
      </summary>
      <div className="auth-dropdown" role="menu">
        {state.handle && <Link role="menuitem" href={`/u/${state.handle}`}>Your profile</Link>}
        <Link role="menuitem" href="/listen">Listen</Link>
        <Link role="menuitem" href="/settings">Settings</Link>
        {wwtb && <a role="menuitem" href={WWTB_URL} data-wwtb-dashboard>WWTB dashboard</a>}
        <button
          role="menuitem"
          type="button"
          onClick={() => void clearDraft().then(() => sb.auth.signOut()).then(() => window.location.reload())}
        >
          Log out
        </button>
      </div>
    </details>
  );
}

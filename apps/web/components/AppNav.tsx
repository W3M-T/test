'use client';
/**
 * Phone bottom bar on app pages: Listen · Record (the big button) · You.
 * Hidden on wide screens, where the feed header has its own Record button.
 */
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { fetchOwnHandle } from '@/lib/account';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { HomeIcon, MicIcon, UserIcon } from './Icons';

export function AppNav() {
  const path = usePathname() ?? '';
  const router = useRouter();
  // undefined while we find out; null when signed out.
  const [handle, setHandle] = useState<string | null | undefined>(undefined);
  const lookup = useRef<Promise<string | null> | null>(null);

  useEffect(() => {
    const sb = clientIsDemo ? null : browserSupabase();
    if (!sb) { setHandle(null); return; }
    let alive = true;
    const track = (p: Promise<string | null>) => {
      lookup.current = p;
      void p.then((h) => { if (alive && lookup.current === p) setHandle(h); });
    };
    const resolve = (uid: string | undefined) => track(uid ? fetchOwnHandle(sb, uid).catch(() => null) : Promise.resolve(null));
    // Set synchronously, so a tap that comes before the session is read still waits for it.
    track(sb.auth.getSession().then(({ data }) => (data.session ? fetchOwnHandle(sb, data.session.user.id).catch(() => null) : null)));
    // Signing in or out after the page loaded (another tab, a refreshed session) updates the bar.
    const { data: sub } = sb.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT' || event === 'USER_UPDATED') resolve(session?.user.id);
    });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, []);

  const loginHere = `/login?next=${encodeURIComponent(path || '/listen')}`;
  const you = handle ? `/u/${handle}` : loginHere;
  // Tapped before we know who you are: wait for the answer instead of sending a signed-in person to log in.
  const onYou = (e: React.MouseEvent) => {
    if (handle !== undefined || !lookup.current) return;
    e.preventDefault();
    void lookup.current.then((h) => router.push(h ? `/u/${h}` : loginHere));
  };
  const on = (p: string) => (path === p || path.startsWith(`${p}/`) ? ' active' : '');

  return (
    <nav className="app-nav" aria-label="App">
      <Link href="/listen" className={`app-nav-item${on('/listen')}`}>
        <HomeIcon size={22} /><span>Listen</span>
      </Link>
      <Link href="/record" className={`app-nav-rec${on('/record')}`} aria-label="Record a pod">
        <span className="rec-dot"><MicIcon size={26} /></span><span>Record</span>
      </Link>
      <Link href={you} onClick={onYou} className={`app-nav-item${handle && path === `/u/${handle}` ? ' active' : ''}`}>
        <UserIcon size={22} /><span>{handle === null ? 'Log in' : 'You'}</span>
      </Link>
    </nav>
  );
}

'use client';
/**
 * Phone bottom bar on app pages: Listen · Record (the big button) · You.
 * Hidden on wide screens, where the feed header has its own Record button.
 */
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { fetchOwnHandle } from '@/lib/account';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { HomeIcon, MicIcon, UserIcon } from './Icons';

export function AppNav() {
  const path = usePathname() ?? '';
  const [handle, setHandle] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    const sb = clientIsDemo ? null : browserSupabase();
    if (!sb) { setHandle(null); return; }
    let alive = true;
    void sb.auth.getSession().then(async ({ data }) => {
      const uid = data.session?.user.id;
      const h = uid ? await fetchOwnHandle(sb, uid) : null;
      if (alive) setHandle(h);
    });
    return () => { alive = false; };
  }, []);

  const you = handle ? `/u/${handle}` : `/login?next=${encodeURIComponent(path || '/listen')}`;
  const on = (p: string) => (path === p || path.startsWith(`${p}/`) ? ' active' : '');

  return (
    <nav className="app-nav" aria-label="App">
      <Link href="/listen" className={`app-nav-item${on('/listen')}`}>
        <HomeIcon size={22} /><span>Listen</span>
      </Link>
      <Link href="/record" className={`app-nav-rec${on('/record')}`} aria-label="Record a pod">
        <span className="rec-dot"><MicIcon size={26} /></span><span>Record</span>
      </Link>
      <Link href={you} className={`app-nav-item${handle && path === `/u/${handle}` ? ' active' : ''}`}>
        <UserIcon size={22} /><span>{handle === null ? 'Log in' : 'You'}</span>
      </Link>
    </nav>
  );
}

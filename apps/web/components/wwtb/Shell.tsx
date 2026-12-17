'use client';
import Link from 'next/link';
import { useContext, useEffect, useState, type ReactNode } from 'react';
import { Avatar } from './bits';
import { href, WwtbContext } from './context';
import { ChevronDown, Logo } from './icons';
import { closeApp, isEmbedded } from '@/lib/wwtb/embedded';
import { setBadge } from '@/lib/wwtb/pwa';

export type Tab = 'board' | 'chat' | 'rundown' | 'past' | 'admin' | 'settings' | null;

export interface ShellProps {
  base: string;
  name: string;
  hue: number | null;
  email?: string | null;
  isAdmin: boolean;
  active: Tab;
  wide?: boolean;
  /** Exactly one screen tall, for the chat (its list scrolls, the composer stays put). */
  fill?: boolean;
  /**
   * No header (logo, account menu): just the section tabs, so the chat gets the room. Settings and
   * Sign out are in the header on every other section.
   */
  bare?: boolean;
  onSignOut?: () => void;
  children: ReactNode;
}

/** Unread team-chat messages, checked every 20 seconds while visible (and when the chat says so). */
function useChatUnread(active: Tab): number {
  const ctx = useContext(WwtbContext);
  const [n, setN] = useState(0);
  useEffect(() => {
    const api = ctx?.api;
    if (!api || ctx?.me.memberId === null) return;
    let live = true;
    const check = () => {
      if (document.visibilityState !== 'visible') return;
      api.chatUnread().then((c) => live && setN(c)).catch(() => undefined);
    };
    check();
    const id = setInterval(check, 20_000);
    const onAnnounce = (e: Event) => setN(Number((e as CustomEvent).detail) || 0);
    window.addEventListener('wwtb:unread', onAnnounce);
    document.addEventListener('visibilitychange', check);
    return () => {
      live = false;
      clearInterval(id);
      window.removeEventListener('wwtb:unread', onAnnounce);
      document.removeEventListener('visibilitychange', check);
    };
  }, [ctx?.api, ctx?.me.memberId, active]);
  // The home-screen icon's badge follows the unread count.
  useEffect(() => { setBadge(n); }, [n]);
  return n;
}

function Tabs({ base, active, admin, unread = 0, className, style }: { base: string; active: Tab; admin: boolean; unread?: number; className?: string; style?: React.CSSProperties }) {
  const tabs: [Tab, string, string][] = [
    // The chat is home; the board is a tab away.
    ['chat', 'Chat', '/'],
    ['board', 'Board', '/board'],
    ['rundown', 'Rundown', '/rundown'],
    ['past', 'Past weeks', '/past'],
  ];
  if (admin) tabs.push(['admin', 'Admin', '/admin']);
  return (
    <nav className={`tabs ${className ?? ''}`} style={style} aria-label="Sections">
      {tabs.map(([key, label, path]) => (
        <Link key={path} href={href(base, path)} prefetch className={active === key ? 'on' : undefined} aria-current={active === key ? 'page' : undefined}>
          {key === 'past' ? <><span className="tl-long">{label}</span><span className="tl-short">Past</span></> : label}
          {key === 'chat' && unread > 0 && active !== 'chat' ? (
            <span className="tbadge" aria-label={`${unread} unread`}>{unread > 99 ? '99+' : unread}</span>
          ) : null}
        </Link>
      ))}
    </nav>
  );
}

/** Inside the Poddn app: back to Poddn (the app's own screen behind WWTB). */
function BackToPoddn() {
  return (
    <button type="button" className="wback" aria-label="Back to Poddn" onClick={closeApp}>
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>
    </button>
  );
}

/**
 * Header, section tabs and page background. On phones the tabs sit under the header (Board,
 * Chat, Rundown, Past; the admin finds Admin in the account menu); on laptops they sit in the header.
 */
export function Shell({ base, name, hue, email, isAdmin, active, wide, fill, bare, onSignOut, children }: ShellProps) {
  const unread = useChatUnread(active);
  const embedded = isEmbedded();
  if (bare) {
    return (
      <div className={`pd${wide ? ' wide' : ''}${fill ? ' fill' : ''}${embedded ? ' inapp' : ''}`}>
        <div className="bare-tabs">
          {embedded ? <BackToPoddn /> : null}
          {/* Phones keep the four sections (as under the header); laptops also get Admin. */}
          <div className="only-phone"><Tabs base={base} active={active} admin={false} unread={unread} className="tph" /></div>
          <div className="only-wide"><Tabs base={base} active={active} admin={isAdmin} unread={unread} className="dk" style={{ width: 'fit-content' }} /></div>
        </div>
        <main style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>{children}</main>
      </div>
    );
  }
  return (
    <div className={`pd${wide ? ' wide' : ''}${fill ? ' fill' : ''}${embedded ? ' inapp' : ''}`}>
      <header className="hd app-hd">
        <div style={{ display: 'flex', alignItems: 'center', gap: embedded ? 10 : 32, minWidth: 0 }}>
          {embedded ? <BackToPoddn /> : null}
          <Link className="brand" href={href(base, '/')} aria-label="WWTB home">
            <Logo height={26} />
            WWTB
          </Link>
          <div className="only-wide">
            <Tabs base={base} active={active} admin={isAdmin} unread={unread} className="dk" />
          </div>
        </div>
        <details className="acctm">
          <summary className="acct" aria-label={`Account menu, signed in as ${name}`}>
            <Avatar name={name} hue={hue} size={32} />
            {name} <ChevronDown />
          </summary>
          <div className="menu gl">
            <div className="who">
              Signed in as <b style={{ color: '#fff' }}>{name}</b>
              {email ? <div>{email}</div> : null}
            </div>
            <Link href={href(base, '/settings')} prefetch className="btn bg sm" aria-current={active === 'settings' ? 'page' : undefined}>
              Settings
            </Link>
            {isAdmin ? (
              <Link href={href(base, '/admin')} prefetch className="btn bg sm only-phone">
                Admin
              </Link>
            ) : null}
            <button type="button" className="btn bg sm bw" onClick={onSignOut}>
              {embedded ? 'Back to Poddn' : 'Sign out'}
            </button>
          </div>
        </details>
      </header>
      <div className="only-phone">
        <Tabs base={base} active={active === 'admin' || active === 'settings' ? null : active} admin={false} unread={unread} className="tph" style={{ margin: '12px 16px 0' }} />
      </div>
      <main style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>{children}</main>
    </div>
  );
}

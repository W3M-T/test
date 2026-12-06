'use client';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Avatar } from './bits';
import { href } from './context';
import { ChevronDown, Logo } from './icons';

export type Tab = 'board' | 'rundown' | 'past' | 'admin' | null;

export interface ShellProps {
  base: string;
  name: string;
  hue: number | null;
  email?: string | null;
  isAdmin: boolean;
  active: Tab;
  wide?: boolean;
  onSignOut?: () => void;
  children: ReactNode;
}

function Tabs({ base, active, admin, className, style }: { base: string; active: Tab; admin: boolean; className?: string; style?: React.CSSProperties }) {
  const tabs: [Tab, string, string][] = [
    ['board', 'Board', '/'],
    ['rundown', 'Rundown', '/rundown'],
    ['past', 'Past weeks', '/past'],
  ];
  if (admin) tabs.push(['admin', 'Admin', '/admin']);
  return (
    <nav className={`tabs ${className ?? ''}`} style={style} aria-label="Sections">
      {tabs.map(([key, label, path]) => (
        <Link key={path} href={href(base, path)} className={active === key ? 'on' : undefined} aria-current={active === key ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

/**
 * Header, section tabs and page background. On phones the tabs sit under the header (Board,
 * Rundown, Past weeks; the admin finds Admin in the account menu); on laptops they sit in the header.
 */
export function Shell({ base, name, hue, email, isAdmin, active, wide, onSignOut, children }: ShellProps) {
  return (
    <div className={`pd${wide ? ' wide' : ''}`}>
      <header className="hd app-hd">
        <div style={{ display: 'flex', alignItems: 'center', gap: 32, minWidth: 0 }}>
          <Link className="brand" href={href(base, '/')} aria-label="WWTB home">
            <Logo height={26} />
            WWTB
          </Link>
          <div className="only-wide">
            <Tabs base={base} active={active} admin={isAdmin} className="dk" />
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
            {isAdmin ? (
              <Link href={href(base, '/admin')} className="btn bg sm only-phone">
                Admin
              </Link>
            ) : null}
            <button type="button" className="btn bg sm bw" onClick={onSignOut}>
              Sign out
            </button>
          </div>
        </details>
      </header>
      <div className="only-phone">
        <Tabs base={base} active={active === 'admin' ? null : active} admin={false} style={{ margin: '12px 16px 0' }} />
      </div>
      <main style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>{children}</main>
    </div>
  );
}

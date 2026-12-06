import Link from 'next/link';
import { signOutAction } from '@/app/actions';
import type { SessionMember } from '@/lib/server';
import { Avatar } from './bits';
import { ChevronDown, Logo } from './icons';
import { SignInForm } from './forms';

type Tab = 'board' | 'rundown' | 'past' | 'admin' | null;

function Tabs({ active, admin, className, style }: { active: Tab; admin: boolean; className?: string; style?: React.CSSProperties }) {
  const tabs: [Tab, string, string][] = [
    ['board', 'Board', '/board'],
    ['rundown', 'Rundown', '/rundown'],
    ['past', 'Past weeks', '/past'],
  ];
  if (admin) tabs.push(['admin', 'Admin', '/admin']);
  return (
    <nav className={`tabs ${className ?? ''}`} style={style} aria-label="Sections">
      {tabs.map(([key, label, href]) => (
        <Link key={href} href={href} className={active === key ? 'on' : undefined} aria-current={active === key ? 'page' : undefined}>
          {label}
        </Link>
      ))}
    </nav>
  );
}

function AccountMenu({ member }: { member: SessionMember }) {
  return (
    <details className="acctm">
      <summary className="acct" aria-label={`Account menu, signed in as ${member.display_name}`}>
        <Avatar name={member.display_name} hue={member.hue} size={32} />
        {member.display_name} <ChevronDown />
      </summary>
      <div className="menu gl">
        <div className="who">
          Signed in as <b style={{ color: '#fff' }}>{member.display_name}</b>
          {member.email ? <div>{member.email}</div> : null}
        </div>
        {member.role === 'admin' ? (
          <Link href="/admin" className="btn bg sm only-phone">
            Admin
          </Link>
        ) : null}
        <form action={signOutAction}>
          <button type="submit" className="btn bg sm bw">
            Sign out
          </button>
        </form>
      </div>
    </details>
  );
}

/**
 * Header, section tabs and page background. On phones the tabs sit under the header (Board,
 * Rundown, Past weeks; the admin finds Admin in the account menu); on laptops they sit in the header.
 */
export function Shell({ member, active, wide, children }: { member: SessionMember; active: Tab; wide?: boolean; children: React.ReactNode }) {
  const admin = member.role === 'admin';
  return (
    <div className={`pd${wide ? ' wide' : ''}`}>
      <header className="hd app-hd">
        <div style={{ display: 'flex', alignItems: 'center', gap: 32, minWidth: 0 }}>
          <Link className="brand" href="/board" aria-label="WWTB home">
            <Logo height={26} />
            WWTB
          </Link>
          <div className="only-wide">
            <Tabs active={active} admin={admin} className="dk" />
          </div>
        </div>
        <AccountMenu member={member} />
      </header>
      <div className="only-phone">
        <Tabs active={active === 'admin' ? null : active} admin={false} style={{ margin: '12px 16px 0' }} />
      </div>
      <main style={{ display: 'flex', flexDirection: 'column', flex: 1 }}>{children}</main>
    </div>
  );
}

/** What every signed-out visitor sees, on every path. */
export function SignInScreen() {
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
        <SignInForm />
        <p className="t3" style={{ fontSize: 14, textAlign: 'center' }}>
          Lost your code? Ask an admin for a new one.
        </p>
      </div>
    </div>
  );
}

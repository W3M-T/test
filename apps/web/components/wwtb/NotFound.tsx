'use client';
import Link from 'next/link';
import { href, useWwtb } from './context';
import { Shell } from './Shell';

export function NotFoundScreen() {
  const { me, base, signOut } = useWwtb();
  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active={null} onSignOut={signOut}>
      <div className="narrow" style={{ padding: '40px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 className="h1">Nothing here</h1>
        <p className="ds">That page does not exist.</p>
        <Link href={href(base, '/board')} className="btn bp" style={{ alignSelf: 'flex-start' }}>
          Back to the board
        </Link>
      </div>
    </Shell>
  );
}

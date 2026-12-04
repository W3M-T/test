'use client';

import Link from 'next/link';
import { useState } from 'react';
import { loginHref } from '@/lib/auth';
import { setFollow } from '@/lib/client-data';
import { PlusCircle } from './PlusCircle';

export function FollowButton({ profileId, initial, name }: { profileId: string; initial: boolean; name: string }) {
  const [on, setOn] = useState(initial);
  const [note, setNote] = useState<string | null>(null);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <button
        className={on ? 'btn btn-glass' : 'btn btn-primary'}
        style={{ width: '100%' }}
        aria-pressed={on}
        onClick={async () => {
          const next = !on;
          setOn(next);
          const res = await setFollow(profileId, next);
          if (res === 'signin') { setOn(!next); setNeedsSignIn(true); setNote(null); }
          else if (res === 'error') { setOn(!next); setNote('That didn’t work. Try again.'); }
          else { setNote(null); setNeedsSignIn(false); }
        }}
      >
        {!on && <PlusCircle />}
        {on ? `Following ${name.split(' ')[0]}` : 'Follow'}
      </button>
      {note && <span className="faint" style={{ fontSize: 13, textAlign: 'center' }}>{note}</span>}
      {needsSignIn && (
        <span className="faint" style={{ fontSize: 13, textAlign: 'center' }}>
          <Link href={loginHref(typeof window === 'undefined' ? null : window.location.pathname)}>Sign in</Link> to follow people.
        </span>
      )}
    </div>
  );
}

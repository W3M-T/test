'use client';

import { useState } from 'react';
import { setFollow } from '@/lib/client-data';
import { PlusCircle } from './PlusCircle';

export function FollowButton({ profileId, initial, name }: { profileId: string; initial: boolean; name: string }) {
  const [on, setOn] = useState(initial);
  const [note, setNote] = useState<string | null>(null);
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
          if (res === 'signin') { setOn(!next); setNote('Sign in at /link to follow people.'); }
          else if (res === 'error') { setOn(!next); setNote('That didn’t work. Try again.'); }
          else setNote(null);
        }}
      >
        {!on && <PlusCircle />}
        {on ? `Following ${name.split(' ')[0]}` : 'Follow'}
      </button>
      {note && <span className="faint" style={{ fontSize: 13, textAlign: 'center' }}>{note}</span>}
    </div>
  );
}

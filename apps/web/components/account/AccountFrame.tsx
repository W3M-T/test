'use client';
import type { SupabaseClient, User } from '@supabase/supabase-js';
import { useCallback, useState, type ReactNode } from 'react';
import { EmailSignIn } from '@/components/EmailSignIn';
import { fetchOwnHandle } from '@/lib/account';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';

/** Signs the user in (existing accounts only) and hands their id + handle to the page. */
export function AccountFrame({ eyebrow, title, danger, demoNote, info, children }: {
  eyebrow: string;
  title: string;
  danger?: boolean;
  demoNote: ReactNode;
  /** Shown before and after sign-in (Play requires the deletion details to be visible up front). */
  info?: ReactNode;
  children: (ctx: { sb: SupabaseClient; user: User; handle: string | null }) => ReactNode;
}) {
  const sb = clientIsDemo ? null : browserSupabase();
  const [ctx, setCtx] = useState<{ user: User; handle: string | null } | null>(null);
  const onSignedIn = useCallback((user: User) => {
    if (!sb) return;
    void fetchOwnHandle(sb, user.id).then((handle) => setCtx({ user, handle }));
  }, [sb]);

  return (
    <div className={`glass form-card${danger ? ' danger-zone' : ''}`} style={{ width: 'min(520px, 100%)' }}>
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      {info}
      {!sb ? (
        <div className="notice">{demoNote}</div>
      ) : !ctx ? (
        <EmailSignIn sb={sb} onSignedIn={onSignedIn} intro="Sign in with the email on your Poddn account. We’ll send a 6-digit code." />
      ) : (
        <>
          <p className="faint" style={{ margin: 0, fontSize: 13.5 }}>
            Signed in as {ctx.handle ? <b>@{ctx.handle}</b> : ctx.user.email}.{' '}
            <button className="mod-link" onClick={() => sb.auth.signOut().then(() => setCtx(null))}>Not you?</button>
          </p>
          {children({ sb, ...ctx })}
        </>
      )}
    </div>
  );
}

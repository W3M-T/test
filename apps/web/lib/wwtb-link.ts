'use client';
/**
 * The way from Poddn to WWTB for people on the WWTB team: a "WWTB dashboard" link in the account
 * menu and in Settings. WWTB members sign in with their Poddn account, so the same wwtb_me() check
 * WWTB itself uses decides who sees it (active team members and Poddn admins).
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

export const WWTB_URL = (process.env.NEXT_PUBLIC_WWTB_URL || 'https://wwtb.poddn.com').replace(/\/+$/, '');

const KEY = 'poddn:wwtb-member';
const known = new Map<string, boolean>();

function remembered(userId: string): boolean {
  if (known.has(userId)) return known.get(userId)!;
  try {
    return sessionStorage.getItem(KEY) === userId;
  } catch {
    return false;
  }
}

function remember(userId: string, member: boolean) {
  known.set(userId, member);
  try {
    if (member) sessionStorage.setItem(KEY, userId);
    else if (sessionStorage.getItem(KEY) === userId) sessionStorage.removeItem(KEY);
  } catch {
    // Private mode: the in-memory answer is enough.
  }
}

/** Whether the signed-in person is on the WWTB team (false while unknown, and when signed out). */
export function useWwtbMember(sb: SupabaseClient | null, userId: string | null | undefined): boolean {
  const [member, setMember] = useState(false);
  useEffect(() => {
    if (!sb || !userId) { setMember(false); return; }
    setMember(remembered(userId));
    let live = true;
    void sb.rpc('wwtb_me').then(({ data, error }) => {
      if (error) return;
      const yes = !!(data as { allowed?: boolean } | null)?.allowed;
      remember(userId, yes);
      if (live) setMember(yes);
    });
    return () => { live = false; };
  }, [sb, userId]);
  return member;
}

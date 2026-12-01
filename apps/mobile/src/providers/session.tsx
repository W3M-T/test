import type { Profile } from '@poddn/core';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { getApi } from '@/lib/api';
import { identify } from '@/lib/monitoring';
import { registerForPush, unregisterPush } from '@/lib/push';

interface SessionContextValue {
  profile: Profile | null;
  loading: boolean;
  onboarded: boolean;
  mode: 'demo' | 'live';
  refresh: () => Promise<void>;
  setProfile: (p: Profile | null) => void;
  /** Unregisters this device's push token, then signs out. */
  signOut: () => Promise<void>;
  markOnboarded: () => void;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const api = getApi();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [onboarded, setOnboarded] = useState(true);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    const p = await api.currentProfile().catch(() => null);
    setProfile(p);
    setOnboarded(p ? await api.isOnboarded().catch(() => true) : true);
  }, [api]);

  useEffect(() => {
    refresh().finally(() => setLoading(false));
    return api.onAuthChange(async (p) => {
      setProfile(p);
      setOnboarded(p ? await api.isOnboarded().catch(() => true) : true);
      identify(p?.id ?? null);
      if (p) registerForPush(api, { prompt: false }).catch(() => {});
    });
  }, [api, refresh]);

  const signOut = useCallback(async () => {
    await unregisterPush(api);
    await api.signOut();
    setProfile(null);
  }, [api]);

  const value = useMemo(
    () => ({ profile, loading, onboarded, mode: api.mode, refresh, setProfile, signOut, markOnboarded: () => setOnboarded(true) }),
    [profile, loading, onboarded, api.mode, refresh, signOut],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error('useSession outside SessionProvider');
  return ctx;
}

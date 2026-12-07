import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { isDemoMode, serverEnv } from '../env';
import { getDeviceStore } from '../store';
import type { DeviceDeps } from './handlers';

export function deviceDeps(): DeviceDeps {
  return { store: getDeviceStore(), siteUrl: serverEnv().siteUrl, allow: pairThrottle() ?? undefined };
}

let cachedThrottle: DeviceDeps['allow'] | null | undefined;

/**
 * Pairing throttle on public.auth_attempt_allowed (the same per-key / per-IP hourly limiter the
 * /api/auth routes use), keyed by HMACs so no raw IPs are stored. Service role only; none in demo
 * mode or without SUPABASE_SERVICE_ROLE_KEY (pairing is refused there anyway).
 */
function pairThrottle(): DeviceDeps['allow'] | null {
  if (cachedThrottle !== undefined) return cachedThrottle;
  const env = serverEnv();
  if (isDemoMode() || !env.serviceRoleKey) return (cachedThrottle = null);
  const admin = createClient(env.supabaseUrl, env.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const hash = (v: string) => createHmac('sha256', env.serviceRoleKey).update(v).digest('hex').slice(0, 40);
  return (cachedThrottle = async (kind, key, ip, perKey, perIp) => {
    const { data, error } = await admin.rpc('auth_attempt_allowed', {
      p_kind: kind, p_key_hash: hash(`${kind}:${key}`), p_ip_hash: ip ? hash(`ip:${ip}`) : null, p_per_key: perKey, p_per_ip: perIp,
    });
    // Never lock every device out over a throttle bug (same choice as lib/auth-server).
    if (error) { console.error(`[device-api] pair throttle: ${error.message}`); return true; }
    return data === true;
  });
}

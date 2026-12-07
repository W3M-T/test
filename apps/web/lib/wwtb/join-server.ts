/** Real dependencies for lib/wwtb/join.ts: Supabase's admin API (service role key, server-only). */
import { createClient } from '@supabase/supabase-js';
import { authServerDeps } from '@/lib/auth-server/supabase';
import { serverEnv } from '@/lib/env';
import { googleClientId } from '@/lib/google-auth';
import type { WwtbJoinDeps } from './join';

export function wwtbJoinDeps(): WwtbJoinDeps | null {
  const base = authServerDeps();
  if (!base) return null;
  const env = serverEnv();
  const admin = createClient(env.supabaseUrl, env.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  const log = (m: string) => console.error(`[wwtb-join] ${m}`);
  return {
    hash: base.hash,
    log,
    accountStatus: base.accountStatus,
    checkHandle: base.checkHandle,
    deleteUser: base.deleteUser,
    async allow(kind, keyHash, ipHash, perKey, perIp) {
      const { data, error } = await admin.rpc('auth_attempt_allowed', { p_kind: kind, p_key_hash: keyHash, p_ip_hash: ipHash, p_per_key: perKey, p_per_ip: perIp });
      if (error) { log(`allow: ${error.message}`); return false; } // codes stay guarded if the throttle breaks
      return data === true;
    },
    async peekCode(code) {
      const { data, error } = await admin.rpc('wwtb_peek_code', { p_code: code });
      if (error) throw new Error(`wwtb_peek_code: ${error.message}`);
      return (data as string | null) ?? null;
    },
    async createConfirmedUser({ email, password, handle }) {
      const { data, error } = await admin.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { handle } });
      if (error || !data.user) {
        const code = (error as { code?: string } | null)?.code ?? '';
        const msg = error?.message ?? 'no user returned';
        if (code === 'email_exists' || code === 'user_already_exists' || /already (been )?registered/i.test(msg)) return { ok: false, code: 'exists', message: msg };
        if (code === 'weak_password' || /password/i.test(msg)) return { ok: false, code: 'weak_password', message: msg };
        return { ok: false, code: 'error', message: msg };
      }
      return { ok: true, userId: data.user.id };
    },
    async verifyGoogleToken(idToken) {
      // Google checks the signature and expiry; we check it was issued to our web client.
      const aud = googleClientId();
      if (!aud) return null;
      try {
        const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`, { cache: 'no-store' });
        if (!res.ok) return null;
        const t = (await res.json()) as { aud?: string; iss?: string; email?: string; email_verified?: string | boolean };
        const issOk = t.iss === 'accounts.google.com' || t.iss === 'https://accounts.google.com';
        const verified = t.email_verified === true || t.email_verified === 'true';
        return t.aud === aud && issOk && verified && t.email ? { email: t.email.toLowerCase() } : null;
      } catch (e) {
        log(`google tokeninfo: ${(e as Error).message}`);
        return null;
      }
    },
    async redeem(userId, code) {
      const { data, error } = await admin.rpc('wwtb_join_redeem', { p_uid: userId, p_code: code });
      if (error) { log(`redeem: ${error.message}`); return { ok: false, error: 'We couldn’t link your account. Try again.' }; }
      return (data as { ok: boolean; name?: string; error?: string } | null) ?? { ok: false };
    },
  };
}

/**
 * Real dependencies for lib/auth-server/flows.ts: Supabase's admin API (service role key,
 * server-only) and Resend. Null when the service role key isn't configured.
 */
import { createHmac } from 'node:crypto';
import type { HandleCheck } from '@poddn/core';
import { createClient } from '@supabase/supabase-js';
import { checkBotId } from 'botid/server';
import { isDemoMode, publicEnv, serverEnv } from '@/lib/env';
import { resendSender } from '@/lib/email/send';
import type { AuthServerDeps } from './flows';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

export function authServerDeps(): AuthServerDeps | null {
  if (isDemoMode()) return null;
  const env = serverEnv();
  const pub = publicEnv();
  if (!env.serviceRoleKey) return null;
  const admin = createClient(env.supabaseUrl, env.serviceRoleKey, NO_SESSION);
  const anon = () => createClient(pub.supabaseUrl, pub.supabaseAnonKey, NO_SESSION);
  const log = (m: string) => console.error(`[auth] ${m}`);

  return {
    siteUrl: env.siteUrl,
    send: resendSender(),
    log,
    hash: (v) => createHmac('sha256', env.serviceRoleKey).update(v).digest('hex').slice(0, 40),

    async allow(kind, keyHash, ipHash, perKey, perIp) {
      const { data, error } = await admin.rpc('auth_attempt_allowed', {
        p_kind: kind, p_key_hash: keyHash, p_ip_hash: ipHash, p_per_key: perKey, p_per_ip: perIp,
      });
      if (error) { log(`allow: ${error.message}`); return true; } // never lock everyone out over a throttle bug
      return data === true;
    },

    async accountStatus(email) {
      const { data, error } = await admin.rpc('auth_account_status', { p_email: email });
      if (error) throw new Error(`auth_account_status: ${error.message}`);
      const row = (data as { user_id: string; confirmed: boolean; handle: string | null }[] | null)?.[0];
      return row ? { userId: row.user_id, confirmed: row.confirmed, handle: row.handle } : null;
    },

    // Vercel BotID: the browser side runs from instrumentation-client.ts on these same paths.
    // Off Vercel (local dev) it always answers "human".
    async isBot() {
      const verdict = await checkBotId();
      if (verdict.isBot) log('bot check: blocked an automated request');
      return verdict.isBot;
    },

    async purgeStaleSignups() {
      const { data, error } = await admin.rpc('purge_stale_signups');
      if (error) throw new Error(error.message);
      if (typeof data === 'number' && data > 0) log(`purged ${data} sign-up(s) never confirmed`);
    },

    async checkHandle(handle) {
      const { data, error } = await admin.rpc('check_handle', { p_handle: handle });
      if (error) { log(`check_handle: ${error.message}`); return null; }
      return data as HandleCheck;
    },

    async createUnconfirmedUser({ email, password, handle }) {
      const { data, error } = await admin.auth.admin.generateLink({ type: 'signup', email, password, options: { data: { handle } } });
      if (error || !data.user) {
        const code = (error as { code?: string } | null)?.code ?? '';
        const msg = error?.message ?? 'no user returned';
        if (code === 'email_exists' || code === 'user_already_exists' || /already (been )?registered/i.test(msg)) return { ok: false, code: 'exists', message: msg };
        if (code === 'weak_password' || /password/i.test(msg)) return { ok: false, code: 'weak_password', message: msg };
        return { ok: false, code: 'error', message: msg };
      }
      return { ok: true, userId: data.user.id, otp: data.properties.email_otp, hashedToken: data.properties.hashed_token };
    },

    async recoveryToken(email) {
      const { data, error } = await admin.auth.admin.generateLink({ type: 'recovery', email });
      if (error) { log(`recovery: ${error.message}`); return null; }
      return { otp: data.properties.email_otp, hashedToken: data.properties.hashed_token };
    },

    async deleteUser(userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) log(`deleteUser: ${error.message}`);
    },

    async emailForHandle(handle) {
      const { data, error } = await admin.rpc('auth_email_for_handle', { p_handle: handle });
      if (error) throw new Error(`auth_email_for_handle: ${error.message}`);
      return (data as string | null) ?? null;
    },

    async passwordSignIn(email, password) {
      const { data, error } = await anon().auth.signInWithPassword({ email, password });
      if (error || !data.session) {
        const code = (error as { code?: string } | null)?.code ?? '';
        const msg = error?.message ?? 'no session';
        if (code === 'email_not_confirmed' || /not confirmed/i.test(msg)) return { ok: false, code: 'unconfirmed', message: msg };
        if (code === 'invalid_credentials' || /invalid login/i.test(msg)) return { ok: false, code: 'invalid', message: msg };
        return { ok: false, code: 'error', message: msg };
      }
      return { ok: true, session: { access_token: data.session.access_token, refresh_token: data.session.refresh_token } };
    },
  };
}

/** The caller's IP as Vercel reports it (used only, hashed, for throttling). */
export function clientIp(req: Request): string | null {
  return req.headers.get('x-real-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? null;
}

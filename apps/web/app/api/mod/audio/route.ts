import { createClient } from '@supabase/supabase-js';
import { isDemoMode, publicEnv, serverEnv } from '@/lib/env';
import { handleModAudio, type ModAudioDeps } from '@/lib/mod/audio';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const NO_SESSION = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

function deps(): ModAudioDeps | null {
  if (isDemoMode()) return null;
  const env = serverEnv();
  const pub = publicEnv();
  if (!env.serviceRoleKey) return null;
  const service = createClient(env.supabaseUrl, env.serviceRoleKey, NO_SESSION);
  return {
    async isModerator(token) {
      const asUser = createClient(pub.supabaseUrl, pub.supabaseAnonKey, { ...NO_SESSION, global: { headers: { Authorization: `Bearer ${token}` } } });
      const { data, error } = await asUser.rpc('am_i_moderator');
      if (error) return /jwt|token|auth/i.test(error.message) ? null : false;
      return data === true;
    },
    async signUrl(bucket, path, ttl) {
      const { data, error } = await service.storage.from(bucket).createSignedUrl(path, ttl);
      return error ? null : data.signedUrl;
    },
  };
}

export function GET(req: Request) {
  return handleModAudio(req, deps());
}

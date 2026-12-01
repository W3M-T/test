/**
 * Environment access. Functions (not constants) so tests can change process.env.
 * NEXT_PUBLIC_* values are inlined into the browser bundle at build time.
 */
export function publicEnv() {
  return {
    supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '',
    siteUrl: (process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000').replace(/\/+$/, ''),
  };
}

/** Demo mode: no Supabase project configured → everything runs on built-in sample blurbs. */
export function isDemoMode(): boolean {
  const e = publicEnv();
  return !e.supabaseUrl || !e.supabaseAnonKey;
}

export function serverEnv() {
  const pub = publicEnv();
  return {
    supabaseUrl: process.env.SUPABASE_URL || pub.supabaseUrl,
    serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY ?? '',
    alexaSkillId: process.env.ALEXA_SKILL_ID ?? '',
    // Secure by default: Alexa requests are verified in production unless explicitly disabled.
    // (Without verification anyone could forge a request as a linked Alexa user.)
    verifyAlexaSignature: verifyFlag(process.env.ALEXA_VERIFY_SIGNATURE),
    siteUrl: pub.siteUrl,
  };
}

function verifyFlag(raw: string | undefined): boolean {
  const v = (raw ?? '').trim().toLowerCase();
  if (v === 'true' || v === '1') return true;
  if (v === 'false' || v === '0') return false;
  return process.env.NODE_ENV === 'production';
}

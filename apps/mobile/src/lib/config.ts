import { BRAND } from '@poddn/core';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const config = {
  supabaseUrl: url,
  supabaseAnonKey: anonKey,
  webUrl: (process.env.EXPO_PUBLIC_WEB_URL ?? `https://${BRAND.webHost}`).replace(/\/$/, ''),
  /** The WWTB team board, opened from Settings by team members. */
  wwtbUrl: (process.env.EXPO_PUBLIC_WWTB_URL ?? 'https://wwtb.poddn.com').replace(/\/$/, ''),
  /** Demo mode: no backend configured, or explicitly forced. Everything works locally. */
  demo: !url || !anonKey || process.env.EXPO_PUBLIC_DEMO === '1',
};

export function shareUrlFor(blurbId: string) {
  return `${config.webUrl}/b/${blurbId}`;
}

export function profileUrlFor(handle: string) {
  return `${config.webUrl}/@${handle}`;
}

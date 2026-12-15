'use client';
/**
 * WWTB inside the Poddn app. The app opens wwtb.poddn.com in its own screen and hands the page the
 * signed-in person's access token (window.__PODDN_APP__, set only on this site before the page
 * loads). The page then talks to Supabase with that token and never signs in, refreshes or signs out
 * by itself: the app keeps the one session and sends a fresh token when asked. That way the app
 * and the page never compete over the same refresh token.
 *
 * Messages to the app (window.ReactNativeWebView.postMessage, JSON):
 *   { type: 'token' }   send a fresh token (the app answers with window.__poddnSetToken(token))
 *   { type: 'close' }   leave WWTB, back to Poddn
 *   { type: 'photos' }  pick photos from the library (answered with window.__poddnPhotos(list))
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { browserSupabase } from '@/lib/client-data';

interface AppBridge {
  token: string;
  v: number;
}
interface AppPhoto {
  name: string;
  type: string;
  /** base64, no data: prefix */
  data: string;
}
declare global {
  interface Window {
    __PODDN_APP__?: AppBridge;
    __poddnSetToken?: (token: string) => void;
    __poddnPhotos?: (photos: AppPhoto[] | null) => void;
    ReactNativeWebView?: { postMessage(message: string): void };
  }
}

export function isEmbedded(): boolean {
  return typeof window !== 'undefined' && !!window.__PODDN_APP__?.token && !!window.ReactNativeWebView;
}

function postToApp(message: Record<string, unknown>) {
  window.ReactNativeWebView?.postMessage(JSON.stringify(message));
}

/** The JWT's claims (not verified here: Supabase checks the token on every call). */
export function tokenClaims(token: string | null | undefined): { sub?: string; email?: string; exp?: number } | null {
  if (!token) return null;
  try {
    const part = token.split('.')[1] ?? '';
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(part.length / 4) * 4, '='));
    return JSON.parse(json) as { sub?: string; email?: string; exp?: number };
  } catch {
    return null;
  }
}

let waiting: ((token: string | null) => void)[] = [];

function installBridge() {
  if (typeof window === 'undefined' || window.__poddnSetToken) return;
  window.__poddnSetToken = (token: string) => {
    if (typeof token !== 'string' || !token) return;
    if (window.__PODDN_APP__) window.__PODDN_APP__.token = token;
    const w = waiting;
    waiting = [];
    w.forEach((fn) => fn(token));
  };
}

/** The current token, asking the app for a fresh one when it's about to expire. */
export async function appToken(): Promise<string | null> {
  installBridge();
  const current = window.__PODDN_APP__?.token ?? null;
  const exp = tokenClaims(current)?.exp ?? 0;
  if (current && exp * 1000 - Date.now() > 60_000) return current;
  const fresh = await new Promise<string | null>((resolve) => {
    waiting.push(resolve);
    postToApp({ type: 'token' });
    setTimeout(() => resolve(null), 8_000);
  });
  return fresh ?? current;
}

/** The signed-in person, from the app's token. */
export function appUser(): { id: string; email: string | null } | null {
  const c = tokenClaims(window.__PODDN_APP__?.token);
  return c?.sub ? { id: c.sub, email: c.email ?? null } : null;
}

export function closeApp() {
  postToApp({ type: 'close' });
}

/** Photos from the phone's library, picked by the app (no camera: Poddn never asks for one). */
export function pickPhotosFromApp(): Promise<File[]> {
  return new Promise((resolve) => {
    window.__poddnPhotos = (list) => {
      window.__poddnPhotos = undefined;
      const files = (list ?? []).flatMap((p) => {
        try {
          const bin = atob(p.data);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
          return [new File([bytes], p.name || 'photo.jpg', { type: p.type || 'image/jpeg' })];
        } catch {
          return [];
        }
      });
      resolve(files);
    };
    postToApp({ type: 'photos' });
  });
}

let embeddedClient: SupabaseClient | null = null;

/** The Supabase client for WWTB: the app's token inside the Poddn app, the browser session elsewhere. */
export function wwtbSupabase(): SupabaseClient | null {
  if (!isEmbedded()) return browserSupabase();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';
  if (!url || !key) return null;
  embeddedClient ??= createClient(url, key, { accessToken: appToken });
  return embeddedClient;
}

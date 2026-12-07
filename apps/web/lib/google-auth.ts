/**
 * "Continue with Google" on the web with Google Identity Services: Google's own button returns
 * an ID token for our web client, and Supabase verifies it (signInWithIdToken). No redirect and
 * no client secret, and Google's prompt names poddn.com. Google emails are verified, so Supabase
 * links the sign-in to an existing Poddn account with the same email; new accounts finish
 * profile setup (username, age) like any new account. See docs/social-sign-in-setup.md.
 *
 * The web client ID is a public identifier. NEXT_PUBLIC_GOOGLE_CLIENT_ID overrides it, and
 * "off" hides the button.
 */
const DEFAULT_CLIENT_ID = '72373325976-38247jbaq4q0tuat6vdp68londvemj82.apps.googleusercontent.com';

export function googleClientId(env: Record<string, string | undefined> = { v: process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID }): string | null {
  const v = (env.v ?? '').trim();
  if (v === 'off') return null;
  return v || DEFAULT_CLIENT_ID;
}

/** A random nonce and its SHA-256 (hex): Google gets the hash, Supabase the raw value. */
export async function makeNonce(): Promise<{ raw: string; hashed: string }> {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { raw, hashed };
}

interface GsiButtonOptions { theme?: string; size?: string; text?: string; shape?: string; width?: number; logo_alignment?: string }
interface Gsi {
  accounts: {
    id: {
      initialize(o: { client_id: string; callback: (r: { credential?: string }) => void; nonce?: string; ux_mode?: string; auto_select?: boolean; itp_support?: boolean; use_fedcm_for_button?: boolean }): void;
      renderButton(el: HTMLElement, o: GsiButtonOptions): void;
    };
  };
}

let loading: Promise<Gsi> | null = null;
/** Loads Google's script once. */
export function loadGsi(): Promise<Gsi> {
  const w = window as unknown as { google?: Gsi };
  if (w.google?.accounts?.id) return Promise.resolve(w.google);
  loading ??= new Promise<Gsi>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (w.google?.accounts?.id ? resolve(w.google) : reject(new Error('Google sign-in didn’t load.')));
    s.onerror = () => {
      loading = null;
      reject(new Error('Google sign-in couldn’t load. Check your connection.'));
    };
    document.head.appendChild(s);
  });
  return loading;
}

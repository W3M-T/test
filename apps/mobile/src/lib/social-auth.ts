/**
 * Native social sign-in: the platform SDK returns an ID token, which Supabase verifies
 * (signInWithIdToken). No browser redirect. New accounts then go through the usual onboarding
 * (username, interests, age gate); an email that already has a Poddn account signs into it.
 *
 *   Apple:  iOS only (App Store rule 4.8 when Google is offered). Needs no keys in the app; the
 *           bundle ID is listed as a client ID on Supabase's Apple provider.
 *   Google: EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (the token's audience, listed first on Supabase's
 *           Google provider) and, on iOS, EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID. Android uses the web
 *           client ID plus an Android client registered with the signing SHA-1; it stays hidden
 *           on Android until EXPO_PUBLIC_GOOGLE_ANDROID=on.
 */
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

export type SocialProvider = 'apple' | 'google';
export interface IdTokenCredential { provider: SocialProvider; token: string; nonce?: string }

/** Thrown when the person closes the sheet: not an error worth showing. */
export class SocialCancelled extends Error {
  constructor() {
    super('cancelled');
  }
}

// Public identifiers (Google Cloud project poddn-445801). The env vars override them; "off" hides Google.
const pick = (env: string | undefined, fallback: string) => (env === 'off' ? '' : env || fallback);
const GOOGLE_WEB_CLIENT_ID = pick(process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID, '72373325976-38247jbaq4q0tuat6vdp68londvemj82.apps.googleusercontent.com');
const GOOGLE_IOS_CLIENT_ID = pick(process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID, '72373325976-2pp1an0k9pv1ius4mtjarglmkdcen7ur.apps.googleusercontent.com');

// Android needs its own OAuth client (package + signing SHA-1) in Google Cloud before sign-in can
// work; that comes after the first EAS Android build. Until then Google stays off on Android.
const GOOGLE_ANDROID_READY = process.env.EXPO_PUBLIC_GOOGLE_ANDROID === 'on';

export function googleConfigured(): boolean {
  if (!GOOGLE_WEB_CLIENT_ID) return false;
  if (Platform.OS === 'ios') return !!GOOGLE_IOS_CLIENT_ID;
  if (Platform.OS === 'android') return GOOGLE_ANDROID_READY;
  return false;
}

export async function appleAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  try {
    const Apple = await import('expo-apple-authentication');
    return await Apple.isAvailableAsync();
  } catch {
    return false;
  }
}

/** Email only: Poddn shows usernames, never real names, so it doesn't ask Apple for one. */
export async function appleCredential(): Promise<IdTokenCredential> {
  const Apple = await import('expo-apple-authentication');
  // Apple gets the SHA-256 of the nonce; Supabase gets the raw nonce and checks it matches.
  const nonce = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const c = await Apple.signInAsync({
      requestedScopes: [Apple.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (!c.identityToken) throw new Error('Apple didn’t return a sign-in token. Try again.');
    return { provider: 'apple', token: c.identityToken, nonce };
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') throw new SocialCancelled();
    throw e;
  }
}

let googleReady = false;
export async function googleCredential(): Promise<IdTokenCredential> {
  const { GoogleSignin, isSuccessResponse, isErrorWithCode, statusCodes } = await import('@react-native-google-signin/google-signin');
  if (!googleReady) {
    GoogleSignin.configure({ webClientId: GOOGLE_WEB_CLIENT_ID, iosClientId: GOOGLE_IOS_CLIENT_ID || undefined });
    googleReady = true;
  }
  try {
    if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const res = await GoogleSignin.signIn();
    if (!isSuccessResponse(res)) throw new SocialCancelled();
    if (!res.data.idToken) throw new Error('Google didn’t return a sign-in token. Try again.');
    return { provider: 'google', token: res.data.idToken };
  } catch (e) {
    if (e instanceof SocialCancelled) throw e;
    if (isErrorWithCode(e) && (e.code === statusCodes.SIGN_IN_CANCELLED || e.code === statusCodes.IN_PROGRESS)) throw new SocialCancelled();
    throw e;
  }
}

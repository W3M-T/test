/**
 * Native social sign-in: the platform SDK returns an ID token, which Supabase verifies
 * (signInWithIdToken). No browser redirect. New accounts then go through the usual onboarding
 * (username, interests, age gate); an email that already has a Poddn account signs into it.
 *
 *   Apple:  iOS only (App Store rule 4.8 when Google is offered). Needs no keys in the app; the
 *           bundle ID is listed as a client ID on Supabase's Apple provider.
 *   Google: EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID (the token's audience, listed first on Supabase's
 *           Google provider) and, on iOS, EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID. Android uses the web
 *           client ID plus an Android client registered with the signing SHA-1.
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

export function googleConfigured(): boolean {
  if (Platform.OS === 'web' || !GOOGLE_WEB_CLIENT_ID) return false;
  return Platform.OS !== 'ios' || !!GOOGLE_IOS_CLIENT_ID;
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

export async function appleCredential(): Promise<IdTokenCredential & { fullName: string | null }> {
  const Apple = await import('expo-apple-authentication');
  // Apple gets the SHA-256 of the nonce; Supabase gets the raw nonce and checks it matches.
  const nonce = Crypto.randomUUID();
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const c = await Apple.signInAsync({
      requestedScopes: [Apple.AppleAuthenticationScope.FULL_NAME, Apple.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (!c.identityToken) throw new Error('Apple didn’t return a sign-in token. Try again.');
    // Apple shares the name only the first time someone signs in to the app.
    const fullName = [c.fullName?.givenName, c.fullName?.familyName].filter(Boolean).join(' ') || null;
    return { provider: 'apple', token: c.identityToken, nonce, fullName };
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

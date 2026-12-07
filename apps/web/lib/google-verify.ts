/**
 * Server-side check of a Google ID token, locally against Google's published signing keys:
 * signature (RS256), issuer, audience (our web client), expiry, and a verified email.
 */
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

const GOOGLE_CERTS = new URL('https://www.googleapis.com/oauth2/v3/certs');
let googleKeys: JWTVerifyGetKey | null = null; // caches and rotates keys per Google's cache headers

export async function verifyGoogleIdToken(token: string, audience: string, keys?: JWTVerifyGetKey): Promise<{ email: string } | null> {
  try {
    const { payload } = await jwtVerify(token, keys ?? (googleKeys ??= createRemoteJWKSet(GOOGLE_CERTS)), {
      issuer: ['https://accounts.google.com', 'accounts.google.com'],
      audience,
      algorithms: ['RS256'],
    });
    const verified = payload.email_verified === true || payload.email_verified === 'true';
    return verified && typeof payload.email === 'string' && payload.email ? { email: payload.email.toLowerCase() } : null;
  } catch {
    return null;
  }
}

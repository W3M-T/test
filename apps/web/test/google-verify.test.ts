import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import { verifyGoogleIdToken } from '@/lib/google-verify';

const AUD = 'web-client.apps.googleusercontent.com';

async function setup() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  const keys = createLocalJWKSet({ keys: [jwk] });
  const sign = (claims: Record<string, unknown>, opts: { iss?: string; aud?: string; exp?: string | number } = {}) =>
    new SignJWT({ email: 'Jay@Example.com', email_verified: true, ...claims })
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuer(opts.iss ?? 'https://accounts.google.com')
      .setAudience(opts.aud ?? AUD)
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? '5m')
      .sign(privateKey);
  return { keys, sign, privateKey };
}

describe('verifyGoogleIdToken (JWKS)', () => {
  it('accepts a valid token and returns the lower-cased verified email', async () => {
    const { keys, sign } = await setup();
    expect(await verifyGoogleIdToken(await sign({}), AUD, keys)).toEqual({ email: 'jay@example.com' });
    expect(await verifyGoogleIdToken(await sign({}, { iss: 'accounts.google.com' }), AUD, keys)).not.toBeNull();
  });

  it('rejects the wrong audience, issuer, an expired token, an unverified email, or a bad signature', async () => {
    const { keys, sign } = await setup();
    expect(await verifyGoogleIdToken(await sign({}, { aud: 'someone-else' }), AUD, keys)).toBeNull();
    expect(await verifyGoogleIdToken(await sign({}, { iss: 'https://evil.example' }), AUD, keys)).toBeNull();
    expect(await verifyGoogleIdToken(await sign({}, { exp: Math.floor(Date.now() / 1000) - 3600 }), AUD, keys)).toBeNull();
    expect(await verifyGoogleIdToken(await sign({ email_verified: false }), AUD, keys)).toBeNull();
    const other = await setup();
    expect(await verifyGoogleIdToken(await other.sign({}), AUD, keys)).toBeNull();
    expect(await verifyGoogleIdToken('not-a-jwt', AUD, keys)).toBeNull();
  });
});

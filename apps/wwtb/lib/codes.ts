import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

// Crockford base32: no I, L, O or U.
export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CODE_LENGTH = 10;

/** A new access code as shown to the admin once: "K7Q2M-9XD4R". */
export function generateCode(): string {
  let s = '';
  for (let i = 0; i < CODE_LENGTH; i++) s += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/**
 * Normalizes what a person typed: case, spaces and dashes don't matter, and the look-alikes Crockford
 * allows are mapped (I and L read as 1, O as 0). Returns null if it cannot be a code.
 */
export function normalizeCode(input: string): string | null {
  const s = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[IL]/g, '1')
    .replace(/O/g, '0');
  if (s.length !== CODE_LENGTH) return null;
  for (const ch of s) if (!CODE_ALPHABET.includes(ch)) return null;
  return s;
}

export function hashCode(normalized: string, pepper: string): string {
  return createHmac('sha256', pepper).update(`wwtb-code:${normalized}`).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  if (ab.length !== bb.length || ab.length === 0) {
    // Still spend the comparison so timing does not depend on whether a row exists.
    timingSafeEqual(ab.length ? ab : Buffer.alloc(32), ab.length ? ab : Buffer.alloc(32));
    return false;
  }
  return timingSafeEqual(ab, bb);
}

export function newSessionToken(): string {
  return randomBytes(32).toString('base64url');
}

export function keyedHash(secret: string, purpose: string, value: string): string {
  return createHmac('sha256', secret).update(`${purpose}:${value}`).digest('hex');
}

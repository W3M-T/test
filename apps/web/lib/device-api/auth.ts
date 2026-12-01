import { createHash, randomBytes } from 'node:crypto';
import type { DeviceStore } from '../store';

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** 32 random bytes, base64url — used for device tokens and poll secrets. */
export function randomSecret(): string {
  return randomBytes(32).toString('base64url');
}

export function bearerToken(req: Request): string | null {
  const h = req.headers.get('authorization') ?? '';
  const m = h.match(/^Bearer\s+(.+)$/i);
  return m ? m[1]!.trim() : null;
}

/** Resolve the device token on the request to a Poddn user id (null = anonymous). */
export async function deviceUser(req: Request, store: DeviceStore): Promise<string | null> {
  const token = bearerToken(req);
  if (!token || !store.writable) return null;
  return store.resolveToken(sha256Hex(token));
}

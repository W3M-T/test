/**
 * Alexa request verification (required for skill certification when you host your own
 * endpoint). Implements Amazon's rules with node:crypto only:
 *  1. SignatureCertChainUrl: https, host s3.amazonaws.com, port 443, path under /echo.api/
 *  2. The PEM chain is currently valid, the leaf's SAN includes echo-api.amazon.com, and the
 *     chain links up to a trusted root CA
 *  3. Signature-256 is a valid RSA-SHA256 signature of the raw body by the leaf key
 *  4. request.timestamp is within 150 seconds of now
 */
import { X509Certificate, verify as cryptoVerify } from 'node:crypto';
import path from 'node:path';
import { rootCertificates } from 'node:tls';

export type VerifyResult = { ok: true } | { ok: false; reason: string };

export interface VerifyOptions {
  rawBody: string;
  certUrl: string | null;
  signature256: string | null;
  /** request.timestamp from the parsed body */
  timestamp: string | null | undefined;
  now?: Date;
  toleranceSeconds?: number;
  fetchPem?: (url: string) => Promise<string>;
  /** PEM strings of trusted roots. Defaults to Node's bundled Mozilla CA store. */
  trustedRoots?: readonly string[];
}

const ALEXA_SAN = 'echo-api.amazon.com';

export function isValidCertUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol.toLowerCase() !== 'https:') return false;
  if (u.hostname.toLowerCase() !== 's3.amazonaws.com') return false;
  if (u.port && u.port !== '443') return false;
  let pathname: string;
  try {
    pathname = decodeURIComponent(u.pathname);
  } catch {
    return false;
  }
  return path.posix.normalize(pathname).startsWith('/echo.api/');
}

export function splitPemChain(pem: string): string[] {
  return pem.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
}

const chainCache = new Map<string, { pems: string[]; expires: number }>();
let parsedRoots: { source: readonly string[]; certs: X509Certificate[] } | null = null;

function rootsFor(source: readonly string[]): X509Certificate[] {
  if (parsedRoots?.source === source) return parsedRoots.certs;
  const certs: X509Certificate[] = [];
  for (const pem of source) {
    try {
      certs.push(new X509Certificate(pem));
    } catch {
      /* skip unparsable roots */
    }
  }
  parsedRoots = { source, certs };
  return certs;
}

async function defaultFetchPem(url: string): Promise<string> {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`cert fetch failed: ${res.status}`);
  return res.text();
}

export async function verifyAlexaRequest(opts: VerifyOptions): Promise<VerifyResult> {
  const now = opts.now ?? new Date();
  const tolerance = (opts.toleranceSeconds ?? 150) * 1000;

  // 4. Timestamp (cheapest check first)
  const ts = opts.timestamp ? Date.parse(opts.timestamp) : NaN;
  if (!Number.isFinite(ts) || Math.abs(now.getTime() - ts) > tolerance) {
    return { ok: false, reason: 'request timestamp is missing or outside the 150 second tolerance' };
  }

  // 1. Cert URL
  if (!isValidCertUrl(opts.certUrl)) return { ok: false, reason: 'invalid SignatureCertChainUrl' };
  if (!opts.signature256) return { ok: false, reason: 'missing Signature-256 header' };

  // 2. Certificate chain
  let pems: string[];
  const cached = chainCache.get(opts.certUrl!);
  if (cached && cached.expires > now.getTime()) {
    pems = cached.pems;
  } else {
    try {
      pems = splitPemChain(await (opts.fetchPem ?? defaultFetchPem)(opts.certUrl!));
    } catch (e) {
      return { ok: false, reason: `could not download certificate chain: ${(e as Error).message}` };
    }
    if (pems.length === 0) return { ok: false, reason: 'certificate chain is empty' };
  }

  let certs: X509Certificate[];
  try {
    certs = pems.map((p) => new X509Certificate(p));
  } catch {
    return { ok: false, reason: 'certificate chain could not be parsed' };
  }
  for (const c of certs) {
    if (now < new Date(c.validFrom) || now > new Date(c.validTo)) {
      return { ok: false, reason: 'certificate is not currently valid' };
    }
  }
  const leaf = certs[0]!;
  const sans = (leaf.subjectAltName ?? '').split(',').map((s) => s.trim().toLowerCase());
  if (!sans.includes(`dns:${ALEXA_SAN}`)) return { ok: false, reason: `certificate SAN does not include ${ALEXA_SAN}` };
  for (let i = 0; i < certs.length - 1; i++) {
    const child = certs[i]!;
    const parent = certs[i + 1]!;
    if (!child.checkIssued(parent) || !child.verify(parent.publicKey)) {
      return { ok: false, reason: 'certificate chain is broken' };
    }
  }
  const last = certs[certs.length - 1]!;
  const roots = rootsFor(opts.trustedRoots ?? rootCertificates);
  const trusted = roots.some(
    (r) => r.fingerprint256 === last.fingerprint256 || (last.checkIssued(r) && last.verify(r.publicKey)),
  );
  if (!trusted) return { ok: false, reason: 'certificate chain does not lead to a trusted root' };

  if (!cached) {
    // Cache until the earliest expiry in the chain (at most a day).
    const expires = Math.min(now.getTime() + 86_400_000, ...certs.map((c) => new Date(c.validTo).getTime()));
    chainCache.set(opts.certUrl!, { pems, expires });
  }

  // 3. Signature over the raw body
  let valid = false;
  try {
    valid = cryptoVerify('sha256', Buffer.from(opts.rawBody, 'utf8'), leaf.publicKey, Buffer.from(opts.signature256, 'base64'));
  } catch {
    valid = false;
  }
  if (!valid) return { ok: false, reason: 'signature does not match the request body' };
  return { ok: true };
}

/** For tests. */
export function clearCertCache() {
  chainCache.clear();
}

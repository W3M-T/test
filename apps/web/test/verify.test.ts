import { execFileSync } from 'node:child_process';
import { createSign } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { clearCertCache, isValidCertUrl, verifyAlexaRequest } from '@/lib/alexa/verify';

const CERT_URL = 'https://s3.amazonaws.com/echo.api/echo-api-cert-test.pem';
let dir = '';
let caPem = '';
let chainPem = '';
let leafKey = '';
let badSanChain = '';

function openssl(...args: string[]) {
  execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
}

function makeLeaf(name: string, san: string) {
  openssl('req', '-newkey', 'rsa:2048', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${san}`);
  writeFileSync(path.join(dir, `${name}.ext`), `subjectAltName=DNS:${san}\nkeyUsage=digitalSignature\n`);
  openssl('x509', '-req', '-in', `${name}.csr`, '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-out', `${name}.pem`, '-days', '2', '-sha256', '-extfile', `${name}.ext`);
  return readFileSync(path.join(dir, `${name}.pem`), 'utf8');
}

beforeAll(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'alexa-cert-'));
  openssl('req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', 'ca.key', '-out', 'ca.pem', '-days', '3', '-subj', '/CN=Test Root CA',
    '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign');
  caPem = readFileSync(path.join(dir, 'ca.pem'), 'utf8');
  chainPem = makeLeaf('leaf', 'echo-api.amazon.com') + caPem;
  leafKey = readFileSync(path.join(dir, 'leaf.key'), 'utf8');
  badSanChain = makeLeaf('evil', 'evil.example.com') + caPem;
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));
beforeEach(() => clearCertCache());

function sign(body: string, key = leafKey) {
  return createSign('sha256').update(body).sign(key, 'base64');
}

const body = () => JSON.stringify({ version: '1.0', request: { type: 'LaunchRequest', timestamp: new Date().toISOString() } });

function opts(raw: string, extra: Partial<Parameters<typeof verifyAlexaRequest>[0]> = {}) {
  return {
    rawBody: raw,
    certUrl: CERT_URL,
    signature256: sign(raw),
    timestamp: JSON.parse(raw).request.timestamp,
    fetchPem: async () => chainPem,
    trustedRoots: [caPem],
    ...extra,
  };
}

describe('Alexa request verification', () => {
  it('accepts a correctly signed request', async () => {
    expect(await verifyAlexaRequest(opts(body()))).toEqual({ ok: true });
  });

  it('rejects a tampered body', async () => {
    const raw = body();
    const res = await verifyAlexaRequest({ ...opts(raw), rawBody: raw.replace('LaunchRequest', 'IntentRequest') });
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('signature') });
  });

  it('rejects stale timestamps (replay protection)', async () => {
    const raw = JSON.stringify({ request: { type: 'LaunchRequest', timestamp: new Date(Date.now() - 200_000).toISOString() } });
    expect(await verifyAlexaRequest(opts(raw))).toMatchObject({ ok: false, reason: expect.stringContaining('timestamp') });
  });

  it('rejects a chain without the echo-api SAN', async () => {
    const res = await verifyAlexaRequest(opts(body(), { fetchPem: async () => badSanChain }));
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('SAN') });
  });

  it('rejects chains that do not lead to a trusted root', async () => {
    const res = await verifyAlexaRequest(opts(body(), { trustedRoots: [] }));
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('trusted root') });
  });

  it('rejects expired certificates', async () => {
    const res = await verifyAlexaRequest(opts(body(), { now: new Date(Date.now() + 5 * 86_400_000), timestamp: new Date(Date.now() + 5 * 86_400_000).toISOString() }));
    expect(res).toMatchObject({ ok: false, reason: expect.stringContaining('not currently valid') });
  });

  it('rejects a missing signature header', async () => {
    expect(await verifyAlexaRequest(opts(body(), { signature256: null }))).toMatchObject({ ok: false });
  });

  it('validates SignatureCertChainUrl like Amazon specifies', () => {
    expect(isValidCertUrl('https://s3.amazonaws.com/echo.api/echo-api-cert.pem')).toBe(true);
    expect(isValidCertUrl('https://s3.amazonaws.com:443/echo.api/echo-api-cert.pem')).toBe(true);
    expect(isValidCertUrl('https://S3.AMAZONAWS.COM/echo.api/echo-api-cert.pem')).toBe(true);
    expect(isValidCertUrl('https://s3.amazonaws.com/echo.api/../echo.api/echo-api-cert.pem')).toBe(true);
    expect(isValidCertUrl('http://s3.amazonaws.com/echo.api/echo-api-cert.pem')).toBe(false);
    expect(isValidCertUrl('https://notamazon.com/echo.api/echo-api-cert.pem')).toBe(false);
    expect(isValidCertUrl('https://s3.amazonaws.com/EcHo.aPi/echo-api-cert.pem')).toBe(false);
    expect(isValidCertUrl('https://s3.amazonaws.com/invalid.path/echo-api-cert.pem')).toBe(false);
    expect(isValidCertUrl('https://s3.amazonaws.com:563/echo.api/echo-api-cert.pem')).toBe(false);
    expect(isValidCertUrl('https://s3.amazonaws.com/echo.api/%2e%2e/evil.pem')).toBe(false);
    expect(isValidCertUrl(null)).toBe(false);
  });
});

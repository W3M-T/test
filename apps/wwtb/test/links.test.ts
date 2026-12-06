// Acceptance check 8: a javascript: link is rejected, and a private address such as 127.0.0.1 is
// never fetched, including via a redirect.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { normalizeLink, siteName, validateTopic } from '../lib/validate.ts';
import {
  checkUrl,
  fetchPageText,
  guardedLookup,
  htmlToText,
  isPublicAddress,
  nodeTransport,
  type Transport,
} from '../lib/safe-fetch.ts';

let server: http.Server;
let hits = 0;
let port = 0;
beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits++;
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end('<html><title>Secret admin page</title><body>internal only internal only internal only</body></html>');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe('link validation on submit', () => {
  it('rejects javascript:, data:, file: and other non-http schemes', () => {
    for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,hi', 'file:///etc/passwd', 'ftp://example.com', 'example.com', '//example.com']) {
      expect(normalizeLink(bad).ok, bad).toBe(false);
    }
    expect(validateTopic({ title: 't', description: 'd', link: 'javascript:alert(document.cookie)' })).toMatchObject({
      ok: false,
      errors: { link: expect.any(String) },
    });
  });

  it('accepts http and https and shows the site name', () => {
    expect(normalizeLink('https://www.example.com/a?b=c')).toEqual({ ok: true, url: 'https://www.example.com/a?b=c' });
    expect(normalizeLink('')).toEqual({ ok: true, url: null });
    expect(siteName('https://www.example.com/a')).toBe('example.com');
    expect(normalizeLink(`https://example.com/${'a'.repeat(2000)}`).ok).toBe(false);
    expect(normalizeLink('https://user:pass@example.com/').ok).toBe(false);
  });
});

describe('address checks', () => {
  it('blocks private, loopback, link-local and special addresses', () => {
    for (const ip of ['127.0.0.1', '127.1.2.3', '10.0.0.1', '172.16.5.4', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:a9fe:a9fe', '224.0.0.1']) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ['93.184.216.34', '1.1.1.1', '2606:4700::1111']) expect(isPublicAddress(ip), ip).toBe(true);
  });

  it('rejects URLs naming blocked hosts before any request', () => {
    for (const u of ['http://127.0.0.1/', 'http://2130706433/', 'http://0x7f000001/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://localhost/', 'http://foo.localhost/', 'http://169.254.169.254/latest/meta-data/', 'javascript:alert(1)']) {
      expect(() => checkUrl(u), u).toThrow();
    }
  });

  it('the socket lookup refuses a hostname that resolves to a private address', async () => {
    const lookup = guardedLookup((_h, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]));
    const err = await new Promise<Error | null>((r) => lookup('evil.example', {}, (e) => r(e)));
    expect(err?.message).toMatch(/non-public/);
    const mixed = guardedLookup((_h, cb) => cb(null, [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.5', family: 4 }]));
    const err2 = await new Promise<Error | null>((r) => mixed('mixed.example', {}, (e) => r(e)));
    expect(err2).not.toBeNull();
  });
});

describe('fetching', () => {
  it('never contacts 127.0.0.1 directly', async () => {
    hits = 0;
    await expect(fetchPageText(`http://127.0.0.1:${port}/`)).rejects.toThrow();
    await expect(fetchPageText(`http://localhost:${port}/`)).rejects.toThrow();
    expect(hits).toBe(0);
  });

  it('never contacts a host whose DNS answer is private (real socket, rebinding-style)', async () => {
    hits = 0;
    const transport = nodeTransport((_h, cb) => cb(null, [{ address: '127.0.0.1', family: 4 }]));
    await expect(fetchPageText(`http://rebind.example:${port}/`, { transport })).rejects.toThrow(/non-public/);
    expect(hits).toBe(0);
  });

  it('a public page that redirects to 127.0.0.1 is not followed', async () => {
    hits = 0;
    const real = nodeTransport();
    const seen: string[] = [];
    const transport: Transport = async (url, opts) => {
      seen.push(url.href);
      if (url.hostname === 'public.example') {
        return { status: 302, location: `http://127.0.0.1:${port}/secret`, contentType: 'text/html', body: '' };
      }
      if (url.hostname === 'public2.example') {
        return { status: 301, location: `http://[::ffff:127.0.0.1]:${port}/`, contentType: '', body: '' };
      }
      if (url.hostname === 'public3.example') {
        return { status: 307, location: `http://localhost:${port}/`, contentType: '', body: '' };
      }
      return real(url, opts);
    };
    await expect(fetchPageText('https://public.example/story', { transport })).rejects.toThrow(/non-public/);
    await expect(fetchPageText('https://public2.example/story', { transport })).rejects.toThrow();
    await expect(fetchPageText('https://public3.example/story', { transport })).rejects.toThrow();
    expect(seen.every((u) => !u.includes('127.0.0.1') && !u.includes('localhost'))).toBe(true);
    expect(hits).toBe(0);
  });

  it('follows public redirects, reads text only, and caps the size', async () => {
    const big = '<p>' + 'word '.repeat(100_000) + '</p>';
    const transport: Transport = async (url, { maxBytes }) => {
      if (url.pathname === '/a') return { status: 302, location: '/b', contentType: '', body: '' };
      if (url.pathname === '/b') return { status: 200, location: null, contentType: 'text/html; charset=utf-8', body: '<title>Story</title><p>Grocery chains are cutting back self-checkout lanes this year.</p>' };
      if (url.pathname === '/pdf') return { status: 200, location: null, contentType: 'application/pdf', body: '' };
      return { status: 200, location: null, contentType: 'text/html', body: big.slice(0, maxBytes) };
    };
    expect(await fetchPageText('https://news.example/a', { transport })).toContain('Grocery chains');
    await expect(fetchPageText('https://news.example/pdf', { transport })).rejects.toThrow(/text/);
    const capped = await fetchPageText('https://news.example/big', { transport });
    expect(capped.length).toBeLessThanOrEqual(12_000);
  });

  it('gives up after 5 seconds', async () => {
    const transport: Transport = (_url, { signal }) =>
      new Promise((_res, rej) => signal.addEventListener('abort', () => rej(new Error('aborted'))));
    const t0 = Date.now();
    await expect(fetchPageText('https://slow.example/', { transport, timeoutMs: 300 })).rejects.toThrow();
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('turns HTML into text without scripts or styles', () => {
    const text = htmlToText('<html><head><title>T &amp; U</title><script>evil()</script></head><body><style>x{}</style><p>Hello&nbsp;world</p></body></html>');
    expect(text).toContain('T & U');
    expect(text).toContain('Hello world');
    expect(text).not.toContain('evil');
  });
});

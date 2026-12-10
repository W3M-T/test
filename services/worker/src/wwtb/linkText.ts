// WWTB: best-effort reading of a topic's link for its AI summary.
//
// - http and https only, at most 5 redirects, every hop checked again
// - private, loopback, link-local and other non-public addresses are refused, both for IP literals
//   and for whatever a hostname resolves to; the check runs inside the socket's DNS lookup, so the
//   address that is checked is the address that is connected to (no DNS rebinding window)
// - 5 s for the whole thing, 200 KB of body at most, text/html or text/plain only
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';

export class LinkFetchError extends Error {}

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['64:ff9b::', 96],
  ['64:ff9b:1::', 48],
  ['100::', 64],
  ['2001::', 32],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['fc00::', 7],
  ['fe80::', 10],
  ['fec0::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

/** True only for globally routable unicast addresses. */
export function isPublicAddress(address: string): boolean {
  let ip = address.replace(/^\[|\]$/g, '');
  const zone = ip.indexOf('%');
  if (zone >= 0) return false; // scoped addresses are link-local by definition
  const family = isIP(ip);
  if (family === 0) return false;
  if (family === 6) {
    // IPv4-mapped / -compatible forms carry an IPv4 address: judge that address.
    const mapped = /^(?:0*:)*(?:ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip) ?? /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(ip);
    if (mapped) {
      if (mapped.length === 2) ip = mapped[1]!;
      else {
        const hi = parseInt(mapped[1]!, 16);
        const lo = parseInt(mapped[2]!, 16);
        ip = `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
      }
      return !blocked.check(ip, 'ipv4');
    }
    if (/^::ffff:/i.test(ip) || /^::[0-9a-f]/i.test(ip)) return false;
    return !blocked.check(ip, 'ipv6');
  }
  return !blocked.check(ip, 'ipv4');
}

export interface HopResponse {
  status: number;
  location: string | null;
  contentType: string;
  body: string;
}

/** One HTTP request, no redirects followed. Replaceable in tests. */
export type Transport = (url: URL, opts: { signal: AbortSignal; maxBytes: number }) => Promise<HopResponse>;

type LookupFn = (hostname: string, cb: (err: Error | null, addrs?: LookupAddress[]) => void) => void;

const systemResolve: LookupFn = (hostname, cb) => dnsLookup(hostname, { all: true, verbatim: true }, cb);

/** A socket lookup that refuses to hand back any non-public address. */
export function guardedLookup(resolve: LookupFn = systemResolve) {
  return (
    hostname: string,
    options: { all?: boolean } | number,
    callback: (err: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void,
  ) => {
    resolve(hostname, (err, addrs) => {
      if (err || !addrs?.length) return callback(err ?? new LinkFetchError('Could not resolve host'), '', 4);
      const bad = addrs.find((a) => !isPublicAddress(a.address));
      if (bad) return callback(new LinkFetchError('Blocked non-public address'), '', 4);
      if (typeof options === 'object' && options.all) return callback(null, addrs);
      return callback(null, addrs[0]!.address, addrs[0]!.family);
    });
  };
}

export function nodeTransport(resolve?: LookupFn): Transport {
  const lookup = guardedLookup(resolve);
  return (url, { signal, maxBytes }) =>
    new Promise<HopResponse>((resolvePromise, reject) => {
      const mod = url.protocol === 'https:' ? https : http;
      const req = mod.request(
        url,
        {
          method: 'GET',
          agent: false,
          lookup: lookup as never,
          signal,
          headers: {
            'user-agent': 'WWTB-LinkReader/1.0 (+summary of a shared link)',
            accept: 'text/html,application/xhtml+xml,application/json;q=0.9,text/plain;q=0.9',
            'accept-encoding': 'identity',
          },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          const contentType = String(res.headers['content-type'] ?? '');
          const location = typeof res.headers.location === 'string' ? res.headers.location : null;
          if ((status >= 300 && status < 400) || !isTextType(contentType)) {
            res.destroy();
            return resolvePromise({ status, location, contentType, body: '' });
          }
          const chunks: Buffer[] = [];
          let size = 0;
          res.on('data', (c: Buffer) => {
            if (size >= maxBytes) return;
            const take = c.subarray(0, maxBytes - size);
            chunks.push(take);
            size += take.length;
            if (size >= maxBytes) {
              res.destroy();
              resolvePromise({ status, location, contentType, body: Buffer.concat(chunks).toString('utf8') });
            }
          });
          res.on('end', () => resolvePromise({ status, location, contentType, body: Buffer.concat(chunks).toString('utf8') }));
          res.on('error', reject);
        },
      );
      req.on('error', reject);
      req.end();
    });
}

function isTextType(ct: string): boolean {
  const t = ct.split(';')[0]!.trim().toLowerCase();
  return t === 'text/html' || t === 'text/plain' || t === 'application/xhtml+xml' || t === 'application/json' || t === 'text/json';
}

/** Throws unless url is http(s) and, if it names an IP literal, that IP is public. */
export function checkUrl(raw: string | URL): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new LinkFetchError('Invalid URL');
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw new LinkFetchError('Only http and https links are read');
  if (u.username || u.password) throw new LinkFetchError('Links with credentials are not read');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (!host) throw new LinkFetchError('Invalid URL');
  if (isIP(host) && !isPublicAddress(host)) throw new LinkFetchError('Blocked non-public address');
  if (/^localhost$|\.localhost$|\.local$|\.internal$/i.test(host)) throw new LinkFetchError('Blocked local host name');
  return u;
}

export interface FetchOptions {
  transport?: Transport;
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
}

export interface FetchedPage {
  url: URL;
  contentType: string;
  body: string;
}

/** Fetches a public text page (every redirect hop checked again). */
export async function fetchPage(link: string, opts: FetchOptions = {}): Promise<FetchedPage> {
  const transport = opts.transport ?? nodeTransport();
  const maxBytes = opts.maxBytes ?? 200_000;
  const maxRedirects = opts.maxRedirects ?? 5;
  const signal = AbortSignal.timeout(opts.timeoutMs ?? 5000);
  let url = checkUrl(link);
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await transport(url, { signal, maxBytes });
    if (res.status >= 300 && res.status < 400) {
      if (!res.location) throw new LinkFetchError('Redirect without a location');
      url = checkUrl(new URL(res.location, url));
      continue;
    }
    if (res.status < 200 || res.status >= 300) throw new LinkFetchError(`HTTP ${res.status}`);
    if (!isTextType(res.contentType)) throw new LinkFetchError('Not a text page');
    return { url, contentType: res.contentType, body: res.body };
  }
  throw new LinkFetchError('Too many redirects');
}

/** Fetches a public page and returns its readable text (title, description, body text). */
export async function fetchPageText(link: string, opts: FetchOptions = {}): Promise<string> {
  const page = await fetchPage(link, opts);
  const text = page.contentType.includes('html') ? htmlToText(page.body) : page.body;
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length < 40) throw new LinkFetchError('No readable text');
  return clean.slice(0, 12_000);
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

export function htmlToText(html: string): string {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  const desc =
    /<meta[^>]+name=["']description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] ??
    /<meta[^>]+property=["']og:description["'][^>]*content=["']([^"']*)["']/i.exec(html)?.[1] ??
    '';
  const body = html
    .replace(/<(script|style|noscript|svg|template|iframe|head|nav|footer|form)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decodeEntities([title, desc, body].join('\n'));
}

export function decodeEntities(text: string): string {
  return text
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+\d*);/gi, (m, e: string) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });
}

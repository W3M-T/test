import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cronAllowed, INDEXNOW_KEY, indexNowBody } from '@/lib/indexnow';

describe('indexNowBody', () => {
  it('keeps same-host URLs once and points at the key file', () => {
    const b = indexNowBody('https://www.poddn.com', [
      'https://www.poddn.com/', 'https://www.poddn.com/for/dads', 'https://www.poddn.com/for/dads',
      'https://evil.example/x', 'not a url',
    ]);
    expect(b).toEqual({
      host: 'www.poddn.com', key: INDEXNOW_KEY, keyLocation: `https://www.poddn.com/${INDEXNOW_KEY}.txt`,
      urlList: ['https://www.poddn.com/', 'https://www.poddn.com/for/dads'],
    });
  });
});

describe('key file', () => {
  it('is published with exactly the key', () => {
    const file = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'public', `${INDEXNOW_KEY}.txt`);
    expect(readFileSync(file, 'utf8').trim()).toBe(INDEXNOW_KEY);
  });
});

describe('cronAllowed', () => {
  it('needs the secret when one is set', () => {
    expect(cronAllowed(new Headers({ authorization: 'Bearer s3' }), 's3')).toBe(true);
    expect(cronAllowed(new Headers({ 'user-agent': 'vercel-cron/1.0' }), 's3')).toBe(false);
  });
  it('falls back to the Vercel Cron user agent', () => {
    expect(cronAllowed(new Headers({ 'user-agent': 'vercel-cron/1.0' }), undefined)).toBe(true);
    expect(cronAllowed(new Headers({ 'user-agent': 'curl/8' }), undefined)).toBe(false);
  });
});

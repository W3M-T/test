/** robots.txt for wwtb.poddn.com (the proxy rewrites /robots.txt here): nothing may be crawled. */
export function GET() {
  return new Response('User-Agent: *\nDisallow: /\n', {
    headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow, noarchive' },
  });
}

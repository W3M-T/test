/**
 * IndexNow: tells Bing (and through it, Copilot and ChatGPT search), Yandex, Seznam and Naver
 * which pages exist or changed, so new pages are picked up in hours instead of weeks. Google
 * doesn't take IndexNow; it reads the sitemap through Search Console.
 *
 * The key is public by design: search engines fetch it from /<key>.txt to check that the site
 * itself sent the list. It lives in public/ and must match INDEXNOW_KEY.
 */
export const INDEXNOW_KEY = '0a7f7fd17e6c62c6abee19a9b8e9a29d';
export const INDEXNOW_ENDPOINT = 'https://api.indexnow.org/indexnow';
/** IndexNow takes at most 10,000 URLs per request. */
export const INDEXNOW_MAX = 10_000;

export type IndexNowBody = { host: string; key: string; keyLocation: string; urlList: string[] };

/** The request body for the given site URL and page URLs: same-host, http(s), de-duplicated. */
export function indexNowBody(siteUrl: string, urls: string[]): IndexNowBody {
  const site = new URL(siteUrl);
  const seen = new Set<string>();
  for (const raw of urls) {
    try {
      const u = new URL(raw);
      if (u.host !== site.host || (u.protocol !== 'https:' && u.protocol !== 'http:')) continue;
      seen.add(u.toString());
    } catch { /* skip junk */ }
    if (seen.size >= INDEXNOW_MAX) break;
  }
  return { host: site.host, key: INDEXNOW_KEY, keyLocation: `${site.origin}/${INDEXNOW_KEY}.txt`, urlList: [...seen] };
}

/**
 * Who may trigger a submission: Vercel Cron (Authorization: Bearer CRON_SECRET when that is set,
 * otherwise its user agent), so nobody else can make the site spam the endpoint.
 */
export function cronAllowed(headers: Headers, secret: string | undefined): boolean {
  const s = secret?.trim();
  if (s) return headers.get('authorization') === `Bearer ${s}`;
  return (headers.get('user-agent') ?? '').startsWith('vercel-cron/');
}

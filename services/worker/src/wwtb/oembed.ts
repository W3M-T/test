/**
 * WWTB chat: rich previews for video and audio links from the sites' own oEmbed endpoints (title,
 * channel or artist, thumbnail). Video pages such as YouTube don't serve their title to a plain
 * fetch, so the generic page reader fails on them; oEmbed is the documented way to ask.
 *
 * Only these fixed endpoints are called, through the same guarded fetch as every other link. The
 * reply is untrusted: only short text fields and an https thumbnail URL are kept.
 */
import { fetchPage, type FetchedPage } from './linkText';

export interface OEmbedPreview {
  title: string;
  description: string;
  site: string;
  image: string | null;
}

/** The oEmbed endpoint for a link, or null when the site has none we use. */
export function oembedEndpoint(href: string): { endpoint: string; site: string } | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, '');
  const parts = u.pathname.split('/').filter(Boolean);
  const q = (base: string, url: string) => `${base}${base.includes('?') ? '&' : '?'}url=${encodeURIComponent(url)}`;

  const yt = youtubeId(u, host, parts);
  if (yt) return { endpoint: q('https://www.youtube.com/oembed?format=json', `https://www.youtube.com/watch?v=${yt}`), site: 'YouTube' };
  if (host === 'vimeo.com' && parts[0] && /^\d+$/.test(parts[0])) return { endpoint: q('https://vimeo.com/api/oembed.json', u.href), site: 'Vimeo' };
  if (host === 'loom.com' && parts[0] === 'share') return { endpoint: q('https://www.loom.com/v1/oembed', u.href), site: 'Loom' };
  if (host === 'open.spotify.com') return { endpoint: q('https://open.spotify.com/oembed', u.href), site: 'Spotify' };
  if (host === 'soundcloud.com' && parts.length >= 2) return { endpoint: q('https://soundcloud.com/oembed?format=json', u.href), site: 'SoundCloud' };
  if (host === 'tiktok.com' && parts.includes('video')) return { endpoint: q('https://www.tiktok.com/oembed', u.href), site: 'TikTok' };
  return null;
}

const ID = /^[A-Za-z0-9_-]{6,20}$/;
function youtubeId(u: URL, host: string, parts: string[]): string | null {
  let id: string | null = null;
  if (host === 'youtu.be') id = parts[0] ?? null;
  else if (host === 'youtube.com' || host === 'music.youtube.com') {
    if (parts[0] === 'watch') id = u.searchParams.get('v');
    else if (parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') id = parts[1] ?? null;
  }
  return id && ID.test(id) ? id : null;
}

function text(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** Reads the oEmbed reply. Thumbnails must be https (the chat page only loads https images). */
export function parseOEmbed(body: string, site: string): OEmbedPreview | null {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(body) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!j || typeof j !== 'object') return null;
  const title = text(j.title, 200);
  const author = text(j.author_name, 100);
  const description = text(j.description, 300) || author;
  let image: string | null = null;
  if (typeof j.thumbnail_url === 'string') {
    try {
      const t = new URL(j.thumbnail_url);
      if (t.protocol === 'https:' && t.href.length <= 1000) image = t.href;
    } catch {
      image = null;
    }
  }
  if (!title && !image) return null;
  return { title, description, site: text(j.provider_name, 80) || site, image };
}

/** The oEmbed preview for a link, or null when the site has no endpoint or it can't be read. */
export async function fetchOEmbed(href: string, fetch: (link: string) => Promise<FetchedPage> = fetchPage): Promise<OEmbedPreview | null> {
  const e = oembedEndpoint(href);
  if (!e) return null;
  try {
    const page = await fetch(e.endpoint);
    return parseOEmbed(page.body, e.site);
  } catch {
    return null;
  }
}

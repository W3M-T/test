/**
 * Links in the WWTB chat that can play right in the conversation: videos, songs, podcasts and
 * pictures. Pure (no React, no network), tested in test/wwtb-embeds.test.ts.
 *
 * A video shows as its thumbnail with a play button and plays in place when tapped (the player
 * itself loads only then). Song and podcast players (Spotify, SoundCloud, Apple Podcasts) are
 * small and show their own artwork and title, so they load as they scroll into view. Every player
 * origin here must also be in frame-src in wwtbCsp (lib/wwtb/host.ts): EMBED_ORIGINS is the list both use.
 */

export type EmbedProvider =
  | 'YouTube' | 'Vimeo' | 'Loom' | 'Spotify' | 'SoundCloud' | 'Apple Podcasts' | 'TikTok' | 'Instagram' | 'Image';

export interface Embed {
  provider: EmbedProvider;
  /** The player (an iframe), or the picture itself for 'Image'. */
  src: string;
  /** Width ÷ height for players that scale with the message, or a fixed height in px. */
  shape: { ratio: number } | { height: number };
  /** A thumbnail known from the link itself (YouTube); otherwise the preview's image is used. */
  thumb?: string;
  /** Audio players: shown right away instead of behind a tap. */
  inline?: boolean;
}

export const EMBED_ORIGINS = [
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
  'https://www.loom.com',
  'https://open.spotify.com',
  'https://w.soundcloud.com',
  'https://embed.podcasts.apple.com',
  'https://www.tiktok.com',
  'https://www.instagram.com',
] as const;

const ID = /^[A-Za-z0-9_-]+$/;

/** "1h2m3s", "90s" or "90" → seconds. */
function seconds(t: string | null): number {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Number(t);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) : 0;
}

function youtube(u: URL, host: string): Embed | null {
  let id: string | null = null;
  let tall = false;
  const parts = u.pathname.split('/').filter(Boolean);
  if (host === 'youtu.be') id = parts[0] ?? null;
  else if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
    if (parts[0] === 'watch') id = u.searchParams.get('v');
    else if (parts[0] === 'shorts') { id = parts[1] ?? null; tall = true; }
    else if (parts[0] === 'embed' || parts[0] === 'live' || parts[0] === 'v') id = parts[1] ?? null;
  }
  if (!id || !ID.test(id) || id.length > 20) return null;
  const start = seconds(u.searchParams.get('t') ?? u.searchParams.get('start'));
  const q = new URLSearchParams({ autoplay: '1', rel: '0', playsinline: '1' });
  if (start) q.set('start', String(start));
  return {
    provider: 'YouTube',
    src: `https://www.youtube-nocookie.com/embed/${id}?${q}`,
    shape: { ratio: tall ? 9 / 16 : 16 / 9 },
    thumb: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
  };
}

/** The player for a link, or null when it's an ordinary page. */
export function embedFor(href: string): Embed | null {
  let u: URL;
  try {
    u = new URL(href);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  const parts = u.pathname.split('/').filter(Boolean);

  const yt = youtube(u, host);
  if (yt) return yt;

  if (host === 'vimeo.com' && parts[0] && /^\d+$/.test(parts[0])) {
    const hash = parts[1] && /^[a-f0-9]+$/i.test(parts[1]) ? `&h=${parts[1]}` : '';
    return { provider: 'Vimeo', src: `https://player.vimeo.com/video/${parts[0]}?autoplay=1&dnt=1${hash}`, shape: { ratio: 16 / 9 } };
  }
  if (host === 'loom.com' && parts[0] === 'share' && parts[1] && ID.test(parts[1])) {
    return { provider: 'Loom', src: `https://www.loom.com/embed/${parts[1]}?autoplay=1`, shape: { ratio: 16 / 9 } };
  }
  if (host === 'open.spotify.com') {
    // Links can carry a locale first: /intl-de/track/…
    const p = parts[0]?.startsWith('intl-') ? parts.slice(1) : parts;
    const [kind, id] = p;
    if (kind && id && ID.test(id) && ['track', 'episode', 'album', 'playlist', 'show', 'artist'].includes(kind)) {
      const single = kind === 'track' || kind === 'episode';
      return { provider: 'Spotify', src: `https://open.spotify.com/embed/${kind}/${id}`, shape: { height: single ? 152 : 352 }, inline: true };
    }
  }
  if ((host === 'soundcloud.com' || host === 'm.soundcloud.com') && parts.length >= 2) {
    const track = `https://soundcloud.com/${parts.join('/')}`;
    const q = new URLSearchParams({ url: track, auto_play: 'false', visual: 'false', show_comments: 'false' });
    return { provider: 'SoundCloud', src: `https://w.soundcloud.com/player/?${q}`, shape: { height: parts.length === 2 ? 166 : 352 }, inline: true };
  }
  if (host === 'podcasts.apple.com' && parts.some((x) => /^id\d+$/.test(x))) {
    const episode = u.searchParams.has('i');
    return { provider: 'Apple Podcasts', src: `https://embed.podcasts.apple.com${u.pathname}${u.search}`, shape: { height: episode ? 175 : 450 }, inline: true };
  }
  if (host === 'tiktok.com' || host === 'm.tiktok.com') {
    const i = parts.indexOf('video');
    const id = i >= 0 ? parts[i + 1] : null;
    if (id && /^\d+$/.test(id)) return { provider: 'TikTok', src: `https://www.tiktok.com/embed/v2/${id}`, shape: { height: 740 } };
  }
  if (host === 'instagram.com' && (parts[0] === 'p' || parts[0] === 'reel' || parts[0] === 'tv') && parts[1] && ID.test(parts[1])) {
    return { provider: 'Instagram', src: `https://www.instagram.com/${parts[0]}/${parts[1]}/embed/`, shape: { height: 600 } };
  }
  if (u.protocol === 'https:' && /\.(png|jpe?g|gif|webp|avif)$/i.test(u.pathname)) {
    return { provider: 'Image', src: u.href, shape: { ratio: 0 } };
  }
  return null;
}

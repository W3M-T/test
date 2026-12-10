import { describe, expect, it } from 'vitest';
import { embedFor, EMBED_ORIGINS } from '@/lib/wwtb/embeds';

describe('WWTB chat embeds', () => {
  it('YouTube: watch, short links, Shorts and start times, via youtube-nocookie', () => {
    expect(embedFor('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toEqual({
      provider: 'YouTube', src: 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&rel=0&playsinline=1', shape: { ratio: 16 / 9 },
      thumb: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    });
    expect(embedFor('https://youtu.be/dQw4w9WgXcQ?t=1m30s')?.src).toContain('/embed/dQw4w9WgXcQ?') ;
    expect(embedFor('https://youtu.be/dQw4w9WgXcQ?t=1m30s')?.src).toContain('start=90');
    expect(embedFor('https://youtube.com/shorts/abcDEF12345')?.shape).toEqual({ ratio: 9 / 16 });
    expect(embedFor('https://m.youtube.com/watch?v=abcDEF12345&t=42')?.src).toContain('start=42');
    expect(embedFor('https://www.youtube.com/@somechannel')).toBeNull();
    expect(embedFor('https://www.youtube.com/watch?v=<script>')).toBeNull();
  });
  it('Vimeo, Loom, Spotify, SoundCloud, Apple Podcasts, TikTok, Instagram', () => {
    expect(embedFor('https://vimeo.com/76979871')?.src).toBe('https://player.vimeo.com/video/76979871?autoplay=1&dnt=1');
    expect(embedFor('https://vimeo.com/76979871/abc123ef')?.src).toContain('&h=abc123ef');
    expect(embedFor('https://www.loom.com/share/0281766fa2d04bb788eaf19e65135184')?.src).toBe('https://www.loom.com/embed/0281766fa2d04bb788eaf19e65135184?autoplay=1');
    expect(embedFor('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=x')).toEqual({
      provider: 'Spotify', src: 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC', shape: { height: 152 }, inline: true,
    });
    expect(embedFor('https://open.spotify.com/intl-de/playlist/37i9dQZF1DXcBWIGoYBM5M')?.shape).toEqual({ height: 352 });
    expect(embedFor('https://open.spotify.com/user/someone')).toBeNull();
    expect(embedFor('https://soundcloud.com/artist/track-name')?.src).toContain('url=https%3A%2F%2Fsoundcloud.com%2Fartist%2Ftrack-name');
    // Audio players show right away, so they must not start on their own.
    expect(embedFor('https://soundcloud.com/artist/track-name')?.src).toContain('auto_play=false');
    expect(embedFor('https://podcasts.apple.com/us/podcast/the-daily/id1200361736?i=1000600000000')).toEqual({
      provider: 'Apple Podcasts', src: 'https://embed.podcasts.apple.com/us/podcast/the-daily/id1200361736?i=1000600000000', shape: { height: 175 }, inline: true,
    });
    expect(embedFor('https://www.tiktok.com/@someone/video/7234567890123456789')?.src).toBe('https://www.tiktok.com/embed/v2/7234567890123456789');
    expect(embedFor('https://www.instagram.com/reel/Cx1AbC2dEfG/?igsh=1')?.src).toBe('https://www.instagram.com/reel/Cx1AbC2dEfG/embed/');
  });
  it('picture links show the picture (https only); other pages are left as links', () => {
    expect(embedFor('https://example.com/photos/kid.JPG')).toEqual({ provider: 'Image', src: 'https://example.com/photos/kid.JPG', shape: { ratio: 0 } });
    expect(embedFor('http://example.com/a.png')).toBeNull();
    expect(embedFor('https://example.com/article')).toBeNull();
    expect(embedFor('javascript:alert(1)')).toBeNull();
    expect(embedFor('not a url')).toBeNull();
  });
  it('every player comes from a host the chat allows to be framed', () => {
    const urls = [
      'https://youtu.be/dQw4w9WgXcQ', 'https://vimeo.com/1', 'https://loom.com/share/abc', 'https://open.spotify.com/episode/abc',
      'https://soundcloud.com/a/b', 'https://podcasts.apple.com/us/podcast/x/id1', 'https://tiktok.com/@a/video/1', 'https://instagram.com/p/abc',
    ];
    for (const u of urls) {
      const e = embedFor(u);
      expect(e, u).not.toBeNull();
      expect(EMBED_ORIGINS.some((o) => e!.src.startsWith(`${o}/`)), u).toBe(true);
    }
  });
});

describe('WWTB chat link cards', () => {
  it('a video shows its title, channel and thumbnail with a play button', async () => {
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { createElement } = await import('react');
    const { LinkEmbed } = await import('@/components/wwtb/Chat');
    const href = 'https://youtube.com/shorts/V76gmOQr3NY?is=x';
    const html = renderToStaticMarkup(createElement(LinkEmbed, { href, embed: embedFor(href)!, info: { title: 'A title', description: 'A channel', site: 'YouTube', image: null } }));
    expect(html).toContain('YouTube · A channel');
    expect(html).toContain('>A title</a>');
    expect(html).toContain('https://i.ytimg.com/vi/V76gmOQr3NY/hqdefault.jpg'); // thumbnail even before a preview image
    expect(html).toContain('Play “A title” here');
    expect(html).not.toContain('<iframe'); // the player loads only when tapped
    const audio = renderToStaticMarkup(createElement(LinkEmbed, { href: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', embed: embedFor('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC')!, info: null }));
    expect(audio).toContain('<iframe');
  });
});

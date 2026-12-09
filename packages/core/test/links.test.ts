import { describe, expect, it } from 'vitest';
import {
  isCanonicalLink, LINK_MAX, linkDraft, linkHandle, normalizeLinks, normalizeSocial,
  normalizeWebsite, profileLinks, SOCIAL_KEYS, SOCIAL_PLATFORMS, SOCIALS_MAX, type SocialKey,
} from '../src';

const url = (r: ReturnType<typeof normalizeWebsite>) => (r.ok ? r.url : `ERROR: ${r.message}`);
const web = (text: string) => url(normalizeWebsite(text));
const social = (key: SocialKey, text: string) => url(normalizeSocial(key, text));

describe('website', () => {
  it('turns what people type into one https address', () => {
    expect(web('mayatalks.com')).toBe('https://mayatalks.com');
    expect(web('  www.MayaTalks.com/  ')).toBe('https://www.mayatalks.com');
    expect(web('http://mayatalks.com')).toBe('https://mayatalks.com');
    expect(web('HTTPS://mayatalks.com/Links?ref=poddn#top')).toBe('https://mayatalks.com/Links?ref=poddn#top');
    expect(web('linktr.ee/mayatalks')).toBe('https://linktr.ee/mayatalks');
    expect(web('münchen.de')).toBe('https://xn--mnchen-3ya.de');
    expect(web('mayatalks.com/café menu'.replace(' ', '%20'))).toBe('https://mayatalks.com/caf%C3%A9%20menu');
  });
  it('refuses anything that isn’t a plain web address', () => {
    for (const bad of [
      'javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)', 'file:///etc/passwd', 'mailto:maya@example.com', 'tel:+15551234', 'ftp://example.com/x',
      'intent://scan/#Intent;scheme=zxing;end', 'poddn://record', 'http:example.com', 'https:/example.com',
      'java\tscript:alert(1)', 'https://exa mple.com', 'https://example.com/a b', 'example.com\njavascript:alert(1)',
      'https://user:pass@example.com', 'https://example.com@evil.example', 'https://example.com:8443', 'example.com:8080',
      'javascript:1', 'https://127.0.0.1', 'https://[::1]/', 'localhost', 'https://localhost:3000', 'https://intranet',
      'not a link', 'https://', '', '   ', 'https://example.com.', 'https://-bad-.com',
    ]) {
      expect(normalizeWebsite(bad).ok, bad).toBe(false);
    }
    expect(web('javascript:alert(1)')).toMatch(/https:\/\//);
  });
  it('escapes markup rather than storing it', () => {
    const r = web('example.com/"><script>alert(1)</script>');
    expect(r).toBe('https://example.com/%22%3E%3Cscript%3Ealert(1)%3C/script%3E');
  });
  it('refuses link shorteners and over-long links', () => {
    expect(web('bit.ly/3xYz')).toMatch(/shortened/);
    expect(web('https://www.tinyurl.com/abc')).toMatch(/shortened/);
    expect(web('https://t.co/abc')).toMatch(/shortened/);
    expect(web('https://bit.ly.example.com/x')).toBe('https://bit.ly.example.com/x');
    expect(web(`example.com/${'a'.repeat(LINK_MAX)}`)).toMatch(/under 200/);
    expect(web(`example.com/${'a'.repeat(LINK_MAX - 'https://example.com/'.length)}`)).toHaveLength(LINK_MAX);
  });
});

describe('socials', () => {
  it('accepts a username or a profile link and stores one canonical URL', () => {
    const cases: [SocialKey, string[], string][] = [
      ['instagram', ['maya.talks', '@maya.talks', 'instagram.com/maya.talks', 'https://www.instagram.com/maya.talks/', 'http://m.instagram.com/maya.talks?igsh=abc', 'INSTAGRAM.com/maya.talks#x'], 'https://www.instagram.com/maya.talks'],
      ['tiktok', ['maya.talks', '@maya.talks', 'tiktok.com/@maya.talks', 'https://www.tiktok.com/@maya.talks?lang=en', 'https://www.tiktok.com/@maya.talks/video/7300000000000000000'], 'https://www.tiktok.com/@maya.talks'],
      ['youtube', ['mayatalks', '@mayatalks', 'youtube.com/@mayatalks', 'https://m.youtube.com/@mayatalks/videos', 'https://www.youtube.com/@mayatalks?si=abc'], 'https://www.youtube.com/@mayatalks'],
      ['youtube', ['https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv/featured'], 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv'],
      ['youtube', ['youtube.com/c/MayaTalks'], 'https://www.youtube.com/c/MayaTalks'],
      ['facebook', ['maya.talks', 'facebook.com/maya.talks', 'https://m.facebook.com/maya.talks/', 'fb.com/maya.talks'], 'https://www.facebook.com/maya.talks'],
      ['facebook', ['https://www.facebook.com/profile.php?id=100012345678901&sk=about'], 'https://www.facebook.com/profile.php?id=100012345678901'],
      ['facebook', ['facebook.com/groups/nightshiftparents/'], 'https://www.facebook.com/groups/nightshiftparents'],
      ['x', ['maya_talks', '@maya_talks', 'x.com/maya_talks', 'https://twitter.com/maya_talks', 'https://mobile.twitter.com/maya_talks/status/123', 'https://x.com/maya_talks?s=21'], 'https://x.com/maya_talks'],
      ['threads', ['maya.talks', '@maya.talks', 'threads.net/@maya.talks', 'https://www.threads.com/@maya.talks'], 'https://www.threads.com/@maya.talks'],
      ['linkedin', ['maya-okafor-1a2b3c', 'linkedin.com/in/maya-okafor-1a2b3c', 'https://uk.linkedin.com/in/maya-okafor-1a2b3c/?trk=x'], 'https://www.linkedin.com/in/maya-okafor-1a2b3c'],
      ['linkedin', ['https://www.linkedin.com/company/poddn/about/'], 'https://www.linkedin.com/company/poddn'],
      ['pinterest', ['mayatalks', '@mayatalks', 'pinterest.com/mayatalks/', 'https://www.pinterest.co.uk/mayatalks/boards', 'https://uk.pinterest.com/mayatalks'], 'https://www.pinterest.com/mayatalks'],
      ['substack', ['mayatalks', 'MayaTalks.substack.com', 'https://mayatalks.substack.com/p/a-post', 'https://open.substack.com/pub/mayatalks/p/a-post'], 'https://mayatalks.substack.com'],
      ['substack', ['substack.com/@mayatalks', 'https://substack.com/@mayatalks/posts'], 'https://substack.com/@mayatalks'],
      ['podcast', ['podcasts.apple.com/us/podcast/maya-talks/id123456', 'http://podcasts.apple.com/us/podcast/maya-talks/id123456'], 'https://podcasts.apple.com/us/podcast/maya-talks/id123456'],
    ];
    for (const [key, inputs, want] of cases) {
      for (const input of inputs) expect(social(key, input), `${key}: ${input}`).toBe(want);
      expect(isCanonicalLink(key, want)).toBe(true);
    }
  });
  it('says what’s wrong', () => {
    expect(social('instagram', 'https://evil.example/maya')).toBe('ERROR: That’s not a link to Instagram.');
    expect(social('instagram', 'instagram.com.evil.example/maya')).toMatch(/not a link to Instagram/);
    expect(social('instagram', 'https://www.instagram.com/p/Cabc123/')).toMatch(/username or the link to your profile/);
    expect(social('instagram', 'instagram.com')).toMatch(/username or the link to your profile/);
    expect(social('instagram', 'maya talks')).toMatch(/username or the link|spaces/);
    expect(social('x', 'maya.talks')).toMatch(/X username/);
    expect(social('x', 'x.com/home')).toMatch(/X username/);
    expect(social('youtube', 'https://youtu.be/dQw4w9WgXcQ')).toMatch(/not a link to YouTube/);
    expect(social('youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ')).toMatch(/YouTube username/);
    expect(social('tiktok', 'https://www.instagram.com/maya')).toMatch(/not a link to TikTok/);
    expect(social('podcast', 'maya talks show')).toMatch(/spaces/);
    expect(social('podcast', 'https://bit.ly/x')).toMatch(/shortened/);
  });
  it('never lets another scheme or another site through', () => {
    for (const key of SOCIAL_KEYS) {
      for (const bad of [
        'javascript:alert(1)', 'data:text/html,hi', 'intent://x', 'https://evil.example/', '//evil.example/maya',
        'https://evil.example/https://www.instagram.com/maya', 'https://www.instagram.com@evil.example/maya', 'maya/../../x',
        'https://x.com:8443/maya', '"><script>', '',
      ]) {
        const r = normalizeSocial(key, bad);
        if (key === 'podcast' && r.ok) {
          // The podcast link can be any site, but still only a plain https address.
          expect(r.url, bad).toMatch(/^https:\/\/evil\.example(\/|$)/);
          continue;
        }
        expect(r.ok, `${key}: ${bad}`).toBe(false);
      }
    }
  });
});

describe('a whole form', () => {
  it('collects the canonical links and the per-field errors', () => {
    const r = normalizeLinks({ website: 'mayatalks.com', instagram: '@maya.talks', tiktok: '  ', x: 'not a handle!', youtube: '' });
    expect(r.website).toBe('https://mayatalks.com');
    expect(r.socials).toEqual({ instagram: 'https://www.instagram.com/maya.talks' });
    expect(Object.keys(r.errors)).toEqual(['x']);
    expect(r.ok).toBe(false);
    expect(normalizeLinks({}).ok).toBe(true);
    expect(normalizeLinks({})).toMatchObject({ website: null, socials: {} });
  });
  it(`allows up to ${SOCIALS_MAX} socials`, () => {
    const six = { instagram: 'a', tiktok: 'ab', youtube: 'abc', facebook: 'abc', x: 'a', threads: 'a' };
    expect(normalizeLinks({ website: 'a.com', ...six }).ok).toBe(true);
    const seven = normalizeLinks({ ...six, pinterest: 'abc' });
    expect(seven.ok).toBe(false);
    expect(seven.problem).toMatch(/up to 6/);
  });
});

describe('showing links', () => {
  const profile = {
    website: 'https://www.mayatalks.com/links',
    socials: {
      podcast: 'https://open.spotify.com/show/abc', instagram: 'https://www.instagram.com/maya.talks',
      substack: 'https://mayatalks.substack.com', youtube: 'https://www.youtube.com/@mayatalks',
    },
  };
  it('lists the website first, then socials in a fixed order', () => {
    const links = profileLinks(profile);
    expect(links.map((l) => l.key)).toEqual(['website', 'instagram', 'youtube', 'substack', 'podcast']);
    expect(links.map((l) => l.label)).toEqual(['mayatalks.com', 'Instagram', 'YouTube', 'Substack', 'Podcast']);
    expect(links.map((l) => l.handle)).toEqual(['mayatalks.com', '@maya.talks', '@mayatalks', 'mayatalks.substack.com', 'open.spotify.com']);
    expect(links.every((l) => l.glyph.length > 0)).toBe(true);
  });
  it('drops anything that isn’t a canonical https link, whatever the server sent', () => {
    expect(profileLinks(null)).toEqual([]);
    expect(profileLinks({})).toEqual([]);
    expect(profileLinks({ website: null, socials: null })).toEqual([]);
    expect(profileLinks({
      website: 'javascript:alert(1)',
      socials: { instagram: 'https://evil.example/maya', x: 'javascript:alert(1)', tiktok: 5, myspace: 'https://myspace.com/x', threads: 'https://www.threads.com/@ok' },
    }).map((l) => l.url)).toEqual(['https://www.threads.com/@ok']);
    expect(profileLinks({ website: 'http://mayatalks.com', socials: ['https://x.com/a'] })).toEqual([]);
    expect(profileLinks({ website: 'https://mayatalks.com', socials: 'nope' }).map((l) => l.key)).toEqual(['website']);
  });
  it('names links by their handle', () => {
    expect(linkHandle('facebook', 'https://www.facebook.com/profile.php?id=1')).toBe('Profile');
    expect(linkHandle('facebook', 'https://www.facebook.com/people/Maya-Okafor/1000123')).toBe('Maya Okafor');
    expect(linkHandle('linkedin', 'https://www.linkedin.com/in/maya-okafor')).toBe('maya-okafor');
    expect(linkHandle('youtube', 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv')).toBe('Channel');
    expect(linkHandle('substack', 'https://substack.com/@maya')).toBe('@maya');
    expect(linkHandle('x', 'https://x.com/maya_talks')).toBe('@maya_talks');
    expect(linkHandle('x', 'nonsense')).toBe('');
  });
  it('prefills the edit form with text that saves back to the same links', () => {
    const all = {
      website: 'https://mayatalks.com/links?x=1',
      socials: {
        instagram: 'https://www.instagram.com/maya.talks', tiktok: 'https://www.tiktok.com/@maya.talks',
        youtube: 'https://www.youtube.com/channel/UCabcdefghijklmnopqrstuv', facebook: 'https://www.facebook.com/profile.php?id=1000123',
        linkedin: 'https://www.linkedin.com/company/poddn', substack: 'https://substack.com/@maya',
      },
    };
    const draft = linkDraft(all);
    expect(draft.instagram).toBe('@maya.talks');
    expect(draft.website).toBe('mayatalks.com/links?x=1');
    const back = normalizeLinks(draft);
    expect(back.ok).toBe(true);
    expect({ website: back.website, socials: back.socials }).toEqual(all);
    for (const p of SOCIAL_PLATFORMS) {
      const one = { socials: { [p.key]: { x: 'https://x.com/a_b', threads: 'https://www.threads.com/@a.b', pinterest: 'https://www.pinterest.com/a_b', podcast: 'https://pod.link/123' }[p.key as string] } };
      if (!one.socials[p.key]) continue;
      expect(normalizeLinks(linkDraft(one)).socials, p.key).toEqual(one.socials);
    }
  });
});

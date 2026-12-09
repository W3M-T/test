import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LINK_MAX, LINK_PATTERNS, LINK_PLATFORMS, SHORTENER_PATTERN, SOCIAL_KEYS, SOCIALS_MAX, type LinkKey } from '@poddn/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ProfileLinks } from '@/components/profile/ProfileLinks';
import { normalizeUser } from '@/lib/mod/client';
import { profileJsonLd } from '@/lib/seo';

const profile = {
  handle: 'maya.talks',
  bio: 'Mom of three under six.',
  avatar_url: null,
  created_at: '2026-06-01T12:00:00.000Z',
  follower_count: 3120,
  blurb_count: 4,
  website: 'https://mayatalks.com',
  socials: { instagram: 'https://www.instagram.com/maya.talks', podcast: 'https://open.spotify.com/show/abc' },
};

describe('"Find me elsewhere" on a profile', () => {
  it('draws the website first, then the socials, each leaving Poddn safely', () => {
    const html = renderToStaticMarkup(<ProfileLinks profile={profile} handle={profile.handle} />);
    expect(html).toContain('Find me elsewhere');
    const anchors = [...html.matchAll(/<a [^>]*>/g)].map((m) => m[0]);
    expect(anchors).toHaveLength(3);
    expect(anchors.map((a) => /href="([^"]*)"/.exec(a)![1])).toEqual([
      'https://mayatalks.com', 'https://www.instagram.com/maya.talks', 'https://open.spotify.com/show/abc',
    ]);
    for (const a of anchors) {
      expect(a).toContain('target="_blank"');
      expect(a).toContain('rel="nofollow ugc noopener noreferrer"');
    }
    expect(html).toContain('>mayatalks.com<');
    expect(html).toContain('>Instagram<');
    expect(html).toContain('opens in a new tab');
  });
  it('draws nothing when there are no links', () => {
    expect(renderToStaticMarkup(<ProfileLinks profile={{}} handle="dre" />)).toBe('');
    expect(renderToStaticMarkup(<ProfileLinks profile={{ website: null, socials: {} }} handle="dre" />)).toBe('');
  });
  it('never draws a link that isn’t a canonical https one, whatever the server sent', () => {
    const html = renderToStaticMarkup(
      <ProfileLinks
        handle="x"
        profile={{
          website: 'javascript:alert(1)',
          socials: { instagram: 'https://evil.example/maya', x: 'data:text/html,hi', tiktok: 'https://www.tiktok.com/@ok.name', bogus: 'https://bogus.example' },
        }}
      />,
    );
    expect(html).not.toMatch(/javascript:|data:|evil\.example|bogus/);
    expect([...html.matchAll(/<a /g)]).toHaveLength(1);
    expect(html).toContain('href="https://www.tiktok.com/@ok.name"');
  });
});

describe('profile structured data', () => {
  it('describes the person and lists their links as sameAs', () => {
    const ld = profileJsonLd(profile, [profile.website, profile.socials.instagram]);
    expect(ld['@type']).toBe('ProfilePage');
    expect(ld.url).toMatch(/\/@maya\.talks$/);
    expect(ld.mainEntity).toMatchObject({
      '@type': 'Person', name: '@maya.talks', description: profile.bio,
      sameAs: ['https://mayatalks.com', 'https://www.instagram.com/maya.talks'],
    });
    expect(profileJsonLd(profile, []).mainEntity.sameAs).toBeUndefined();
  });
});

describe('moderators see the links', () => {
  it('mod_user() carries website and socials through', () => {
    const u = normalizeUser({ profile: { id: 'u1', handle: 'maya', display_name: 'maya', bio: null, avatar_url: null, created_at: '2026-01-01T00:00:00Z', website: profile.website, socials: profile.socials } });
    expect(u?.profile.website).toBe(profile.website);
    expect(u?.profile.socials).toEqual(profile.socials);
    expect(normalizeUser({ profile: { id: 'u1', handle: 'maya' } })?.profile).toMatchObject({ website: null, socials: null });
  });
});

// The link rules live twice: packages/core/src/links.ts and the migration. This keeps them in step.
describe('the database agrees with @poddn/core about links', () => {
  const sql = readFileSync(fileURLToPath(new URL('../../../supabase/migrations/20261215000001_profile_links.sql', import.meta.url)), 'utf8');
  it('every place has a pattern, and the migration holds the very same text', () => {
    expect(LINK_PLATFORMS.map((p) => p.key).sort()).toEqual((['website', ...SOCIAL_KEYS] as LinkKey[]).sort());
    for (const key of SOCIAL_KEYS) {
      if (key === 'podcast') continue;
      expect(sql, key).toContain(`when '${key}' then p_url ~ '${LINK_PATTERNS[key]}'`);
    }
    expect(sql).toContain("when 'podcast' then public.profile_web_url_ok(p_url)");
    expect(LINK_PATTERNS.podcast).toBe(LINK_PATTERNS.website);
    expect(sql).toContain(`p_url ~ '${LINK_PATTERNS.website}'`);
    expect(sql).toContain(`p_url !~ '${SHORTENER_PATTERN}'`);
    expect(sql).toContain(`char_length(p_url) <= ${LINK_MAX}`);
    expect(sql).toContain(`select count(*) <= ${SOCIALS_MAX}`);
  });
  it('patterns are plain enough to mean the same in JavaScript and Postgres', () => {
    for (const p of [...Object.values(LINK_PATTERNS), SHORTENER_PATTERN]) {
      expect(p).not.toMatch(/[\\']/);
      expect(p.startsWith('^https://')).toBe(true);
    }
  });
});

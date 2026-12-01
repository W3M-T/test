import { describe, expect, it } from 'vitest';
import { initials, resolveAudioUrl } from '@/lib/audio';
import { demoBlurbs, demoFeed, demoProfile, demoProfileBlurbs, demoReplies, demoSearch, DEMO_FOLLOWING } from '@/lib/demo-feed';
import { getReadStore } from '@/lib/store';

describe('demo data layer', () => {
  it('resolves demo audio keys against a base URL', () => {
    expect(resolveAudioUrl('demo/02.m4a')).toBe('/demo/02.m4a');
    expect(resolveAudioUrl('demo/02.m4a', 'https://poddn.app/')).toBe('https://poddn.app/demo/02.m4a');
    expect(resolveAudioUrl('https://cdn.example/a.m4a', 'https://poddn.app')).toBe('https://cdn.example/a.m4a');
    expect(resolveAudioUrl(null)).toBeNull();
    expect(initials('Maya Okafor')).toBe('MO');
    expect(initials('poddn')).toBe('PO');
  });

  it('For You never shows plain replies, and mixes an emerging voice early', () => {
    const feed = demoFeed({ mode: 'for_you', limit: 10 });
    expect(feed.every((b) => b.parent_id === null || b.is_duet)).toBe(true);
    expect(new Set(feed.map((b) => b.id)).size).toBe(feed.length);
    // Position 3 is an emerging-pool slot: a small voice still being tested.
    expect(feed[3]!.listen_count).toBeLessThan(1000);
  });

  it('Following only includes followed, non-anonymous voices, newest first', () => {
    const feed = demoFeed({ mode: 'following', limit: 20 });
    expect(feed.length).toBeGreaterThan(0);
    expect(feed.every((b) => (DEMO_FOLLOWING as readonly string[]).includes(b.author.handle) && !b.is_anonymous)).toBe(true);
    expect(feed.map((b) => b.created_at)).toEqual([...feed.map((b) => b.created_at)].sort().reverse());
  });

  it('Trending ranks by velocity and topics filter', () => {
    expect(demoFeed({ mode: 'trending', limit: 1 })[0]!.author.handle).toBe('tashatells');
    expect(demoFeed({ mode: 'topic', topic: 'science' }).every((b) => b.topic === 'science')).toBe(true);
  });

  it('profiles hide anonymous posts and split blurbs/replies', () => {
    const priya = demoProfile('@priya.k')!;
    expect(demoProfileBlurbs(priya.id, 'blurbs')).toHaveLength(0);
    const sofia = demoProfile('sofi.r')!;
    expect(sofia.viewer_follows).toBe(true);
    expect(demoProfileBlurbs(sofia.id, 'replies').every((b) => b.parent_id)).toBe(true);
    expect(demoReplies('00000000-0000-4000-9000-000000000008')).toHaveLength(1);
    expect(demoSearch('chicken')[0]!.title).toContain('chicken');
    expect(demoBlurbs().find((b) => b.is_anonymous)!.author.id).toBeNull();
  });

  it('uses demo mode when Supabase env is missing', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    expect(getReadStore().mode).toBe('demo');
  });
});

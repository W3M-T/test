import { describe, expect, it } from 'vitest';
import { normalizeHeld, normalizeUser } from '@/lib/mod/client';

// Shapes exactly as returned by supabase/migrations/20261203000002_safety_functions.sql
describe('moderator payload normalization', () => {
  it('flattens mod_held rows', () => {
    const h = normalizeHeld({
      target_type: 'blurb', target_id: 'b1', held_reason: 'provider unavailable', created_at: '2026-12-01T00:00:00Z',
      author: { id: 'u1', handle: 'dre', display_name: 'Dre', strikes: 0, suspended_until: null, banned: false },
      target: { id: 'b1', title: 'T', transcript: 'words', caption: null, topic: 'business', is_anonymous: true, duration_ms: 24000, moderation: { flagged: false } },
    });
    expect(h).toMatchObject({ id: 'b1', title: 'T', transcript: 'words', is_anonymous: true, duration_ms: 24000, held_reason: 'provider unavailable' });
    expect(h.author?.handle).toBe('dre');
    expect(h.moderation).toEqual({ flagged: false });
  });

  it('maps mod_user (profile-nested status, reports_against, moderator_id)', () => {
    const u = normalizeUser({
      profile: { id: 'u1', handle: 'dre', display_name: 'Dre', strikes: 2, suspended_until: '2026-12-10T00:00:00Z', banned: false, role: 'user', bio: null, avatar_url: null, created_at: '2026-01-01T00:00:00Z' },
      blurbs: [{ id: 'b1', title: 'x', status: 'ready', is_anonymous: false, created_at: '2026-12-01T00:00:00Z' }],
      comments: [], reports_against: [{ id: 'r1', target_type: 'blurb', target_id: 'b1', reason: 'spam', status: 'open', created_at: '2026-12-01T00:00:00Z' }],
      actions: [{ id: 'a1', action: 'warn', target_type: 'profile', target_id: 'u1', reason: 'x', moderator_id: 'm1', created_at: '2026-12-01T00:00:00Z' }],
    })!;
    expect(u.strikes).toBe(2);
    expect(u.suspended_until).toBe('2026-12-10T00:00:00Z');
    expect(u.banned_at).toBeNull();
    expect(u.reports).toHaveLength(1);
    expect(u.actions?.[0]?.moderator?.id).toBe('m1');
    expect(normalizeUser(null)).toBeNull();
  });
});

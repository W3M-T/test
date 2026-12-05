import { describe, expect, it, vi } from 'vitest';
import { ANON_PRIVACY, anonNote, loadAnonStatus, until } from '@/lib/anonymous';

const NOW = Date.parse('2026-12-05T12:00:00Z');
const at = (ms: number) => new Date(NOW + ms).toISOString();

describe('anonymous posting status', () => {
  it('says how long until something opens up, rounding up', () => {
    expect(until(at(30_000), NOW)).toBe('in a minute');
    expect(until(at(40 * 60_000), NOW)).toBe('in 40 minutes');
    expect(until(at(61 * 60_000), NOW)).toBe('in 2 hours');
    expect(until(at(50 * 60_000 + 3_600_000 - 50 * 60_000), NOW)).toBe('in an hour');
    expect(until(at(23 * 3_600_000), NOW)).toBe('in 23 hours');
    expect(until(at(30 * 3_600_000), NOW)).toBe('in 2 days');
    expect(until(at(24 * 3_600_000), NOW)).toBe('tomorrow');
    expect(until(null, NOW)).toBeNull();
    expect(until('nonsense', NOW)).toBeNull();
  });
  it('explains the switch in every state', () => {
    expect(anonNote(undefined, NOW)).toMatch(/Checking/);
    expect(anonNote(null, NOW)).toMatch(/couldn’t check/);
    expect(anonNote({ allowed: true, remaining_today: 3 }, NOW)).toBe(`${ANON_PRIVACY} 3 anonymous pods left today.`);
    expect(anonNote({ allowed: true, remaining_today: 1 }, NOW)).toMatch(/1 anonymous pod left today\.$/);
    expect(anonNote({ allowed: false, code: 'age', reason: 'Anonymous posting is for people 18 and older.' }, NOW))
      .toBe('Anonymous posting is for people 18 and older.');
    expect(anonNote({ allowed: false, code: 'new_account', available_at: at(47 * 3_600_000) }, NOW))
      .toBe('Anonymous posting unlocks in 2 days, 3 days after you joined.');
    expect(anonNote({ allowed: false, code: 'daily_limit', available_at: at(5 * 3_600_000) }, NOW))
      .toBe('You’ve posted 3 anonymous pods today. You can post another in 5 hours.');
  });
  it('the privacy line is honest about what Poddn can see', () => {
    expect(ANON_PRIVACY).toMatch(/won’t see your name or photo/);
    expect(ANON_PRIVACY).toMatch(/Poddn can still tell it’s yours/);
  });
  it('loads the status from the database, and returns null on failure', async () => {
    const ok = { rpc: vi.fn(async () => ({ data: { allowed: true, remaining_today: 2 }, error: null })) };
    expect(await loadAnonStatus(ok)).toEqual({ allowed: true, remaining_today: 2 });
    expect(ok.rpc).toHaveBeenCalledWith('get_anonymous_status');
    const bad = { rpc: vi.fn(async () => ({ data: null, error: { message: 'boom' } })) };
    expect(await loadAnonStatus(bad)).toBeNull();
  });
});

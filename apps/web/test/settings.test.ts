import { DEFAULT_PUSH_PREFS, DEFAULT_SETTINGS } from '@poddn/core';
import { describe, expect, it } from 'vitest';
import { applyPatch, DEFAULT_MY_SETTINGS, nearestRateIndex, normalizeSettings, PLAYBACK_RATES } from '@/lib/settings';

describe('web settings', () => {
  it('fills in defaults for anything missing or malformed', () => {
    expect(normalizeSettings(null)).toEqual(DEFAULT_MY_SETTINGS);
    const s = normalizeSettings({ narrator: true, earcons: 'yes', playback_rate: 9, push: { likes: true, follows: 'no' } });
    expect(s.narrator).toBe(true);
    expect(s.earcons).toBe(DEFAULT_SETTINGS.earcons);
    expect(s.playback_rate).toBe(DEFAULT_SETTINGS.playback_rate);
    expect(s.push.likes).toBe(true);
    expect(s.push.follows).toBe(DEFAULT_PUSH_PREFS.follows);
  });

  it('keeps unknown server keys out', () => {
    const s = normalizeSettings({ care_notice_seen: true, push: { spam: true } });
    expect('care_notice_seen' in s).toBe(false);
    expect('spam' in s.push).toBe(false);
  });

  it('maps a saved speed to the nearest one the player offers', () => {
    expect(PLAYBACK_RATES[nearestRateIndex(1)]).toBe(1);
    expect(PLAYBACK_RATES[nearestRateIndex(1.4)]).toBe(1.5);
    expect(PLAYBACK_RATES[nearestRateIndex(0.5)]).toBe(0.8);
    expect(PLAYBACK_RATES[nearestRateIndex(3)]).toBe(2);
  });

  it('merges a patch, including one push category, without dropping the others', () => {
    const next = applyPatch(DEFAULT_MY_SETTINGS, { autoplay: false, push: { likes: true } });
    expect(next.autoplay).toBe(false);
    expect(next.push).toEqual({ ...DEFAULT_PUSH_PREFS, likes: true });
    expect(DEFAULT_MY_SETTINGS.push.likes).toBe(DEFAULT_PUSH_PREFS.likes);
  });
});

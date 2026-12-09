import { describe, expect, it } from 'vitest';
import { isAudioFirst, isAudioFirstDevice, nextSoundPref, parseSoundPref, soundDecision, whenSoundBlocked } from '../src';

describe('sound preference', () => {
  it('starts silent for someone new', () => {
    expect(soundDecision({})).toEqual({ sound: false, audioFirst: false, reason: 'new_visitor' });
    expect(soundDecision({ stored: null })).toMatchObject({ sound: false });
  });
  it('is sticky: once sound is on it stays on, until it is turned off again', () => {
    let stored = parseSoundPref(null);
    expect(soundDecision({ stored }).sound).toBe(false);
    stored = nextSoundPref({ stored }, true); // tap for sound on one pod
    expect(stored).toBe('on');
    // Every pod after it, and the next visit:
    expect(soundDecision({ stored })).toEqual({ sound: true, audioFirst: false, reason: 'remembered_on' });
    stored = nextSoundPref({ stored }, false); // the speaker button
    expect(stored).toBe('off');
    expect(soundDecision({ stored })).toEqual({ sound: false, audioFirst: false, reason: 'remembered_off' });
  });
  it('only trusts what it stored itself', () => {
    expect(parseSoundPref('on')).toBe('on');
    expect(parseSoundPref('off')).toBe('off');
    for (const junk of ['', '1', 'true', 'ON', undefined, null]) expect(parseSoundPref(junk)).toBeNull();
  });
});

describe('audio-first surfaces are never silent', () => {
  it('Alexa, glasses and headsets play with sound whatever is stored', () => {
    for (const device of ['alexa', 'glasses', 'vr'] as const) {
      expect(isAudioFirstDevice(device)).toBe(true);
      for (const stored of [null, 'off', 'on'] as const) {
        expect(soundDecision({ device, stored })).toEqual({ sound: true, audioFirst: true, reason: 'audio_first' });
      }
    }
    for (const screen of ['web', 'feed', 'other', null, undefined]) expect(isAudioFirstDevice(screen)).toBe(false);
  });
  it('hands-free mode, the narrator, voice commands and screen readers too', () => {
    for (const ctx of [{ handsFree: true }, { narrator: true }, { voice: true }, { screenReader: true }]) {
      expect(isAudioFirst(ctx)).toBe(true);
      expect(soundDecision({ ...ctx, stored: 'off' })).toMatchObject({ sound: true, audioFirst: true });
      expect(soundDecision(ctx)).toMatchObject({ sound: true, audioFirst: true });
    }
  });
  it('an audio-first session never overwrites the choice made on a screen', () => {
    expect(nextSoundPref({ handsFree: true, stored: 'off' }, true)).toBeNull();
    expect(nextSoundPref({ screenReader: true }, false)).toBeNull();
    expect(nextSoundPref({ device: 'alexa' }, false)).toBeNull();
  });
  it('when the browser blocks sound: screens keep captions going until a tap; headsets keep their start button', () => {
    expect(whenSoundBlocked({ stored: 'on' })).toBe('captions_until_tap');
    expect(whenSoundBlocked({ narrator: true })).toBe('captions_until_tap');
    expect(whenSoundBlocked({ handsFree: true })).toBe('wait_for_start');
    expect(whenSoundBlocked({ device: 'vr' })).toBe('wait_for_start');
  });
});

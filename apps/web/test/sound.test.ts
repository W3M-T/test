import { nextSoundPref, parseCaptionSize, soundDecision, whenSoundBlocked } from '@poddn/core';
import { describe, expect, it } from 'vitest';
import { handleAlexa } from '@/lib/alexa/handler';
import * as device from '@/lib/device-api/handlers';
import { isHeadsetBrowser } from '@/lib/device';
import { newTally, tallyEnd, tallyLeave, tallyTick } from '@/lib/listen-tally';
import { cookieValue, SOUND_COOKIE, soundPrefFrom } from '@/lib/resume';
import { demoStore } from '@/lib/store';
import { envelope, fakeStore, SITE } from './helpers';

const QUEST = 'Mozilla/5.0 (X11; Linux x86_64; Quest 3) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/36.0 Chrome/128.0 VR Safari/537.36';
const PHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1';

/** How the listening page decides, from the browser and what it remembers. */
const decide = (ua: string, cookie: string | null, stored: string | null = null) =>
  soundDecision({ stored: soundPrefFrom(cookie, stored), handsFree: isHeadsetBrowser(ua) });

describe('sound preference on the website', () => {
  it('reads the cookie among the other remember-me cookies', () => {
    const header = `poddn_mode=listen; ${SOUND_COOKIE}=on; poddn_resume=abc.30`;
    expect(cookieValue(header, SOUND_COOKIE)).toBe('on');
    expect(cookieValue(header, 'poddn_mode')).toBe('listen');
    expect(cookieValue(header, 'missing')).toBeNull();
    expect(cookieValue(null, SOUND_COOKIE)).toBeNull();
    expect(cookieValue('poddn_sound=%E0%A4%A', SOUND_COOKIE)).toBeNull();
  });

  it('starts a new visitor silent', () => {
    expect(soundPrefFrom(null)).toBeNull();
    expect(decide(PHONE, null)).toMatchObject({ sound: false, reason: 'new_visitor' });
    expect(decide(PHONE, 'poddn_sound=loud')).toMatchObject({ sound: false, reason: 'new_visitor' });
  });

  it('sticks once chosen: on stays on, off stays off, across pods and visits', () => {
    const screen = { stored: null, handsFree: false };
    const on = nextSoundPref(screen, true);
    expect(on).toBe('on');
    expect(decide(PHONE, `${SOUND_COOKIE}=${on}`)).toMatchObject({ sound: true, reason: 'remembered_on' });
    const off = nextSoundPref({ ...screen, stored: on }, false);
    expect(off).toBe('off');
    expect(decide(PHONE, `${SOUND_COOKIE}=${off}`)).toMatchObject({ sound: false, reason: 'remembered_off' });
  });

  it('falls back to browser storage when the cookie is missing', () => {
    expect(soundPrefFrom('', 'on')).toBe('on');
    expect(soundPrefFrom('poddn_sound=off', 'on')).toBe('off');
    expect(soundPrefFrom(null, 'nonsense')).toBeNull();
  });

  it('keeps captions going until a tap when the browser refuses remembered sound', () => {
    expect(whenSoundBlocked({ stored: 'on', handsFree: false })).toBe('captions_until_tap');
  });
});

describe('audio-first surfaces never start silent', () => {
  it('plays with sound on a headset or glasses whatever was remembered', () => {
    for (const cookie of [null, 'poddn_sound=off', 'poddn_sound=on']) {
      expect(decide(QUEST, cookie)).toMatchObject({ sound: true, audioFirst: true });
    }
    expect(whenSoundBlocked({ stored: 'off', handsFree: true })).toBe('wait_for_start');
  });

  it('never stores a choice from an audio-first surface', () => {
    expect(nextSoundPref({ stored: 'off', handsFree: true }, true)).toBeNull();
    expect(nextSoundPref({ stored: null, narrator: true }, false)).toBeNull();
    expect(nextSoundPref({ stored: null, voice: true }, false)).toBeNull();
  });

  it('turns sound on for the narrator and for voice commands', () => {
    expect(soundDecision({ stored: 'off', narrator: true }).sound).toBe(true);
    expect(soundDecision({ stored: 'off', voice: true }).sound).toBe(true);
    expect(soundDecision({ stored: null, screenReader: true }).sound).toBe(true);
  });

  it('leaves Alexa playing audio straight away', async () => {
    const res = await handleAlexa(envelope({ type: 'LaunchRequest' }), { store: fakeStore(), siteUrl: SITE });
    const play = res.response.directives?.find((d) => d.type === 'AudioPlayer.Play');
    expect(play).toBeTruthy();
    expect(JSON.stringify(res)).not.toMatch(/tap for sound|captions?/i);
  });

  it('leaves the paired-device feed serving audio with nothing about sound being off', async () => {
    const res = await device.getFeed(new Request(`${SITE}/api/v1/feed?limit=3`), { store: demoStore(), siteUrl: SITE });
    const body = await res.json();
    expect(body.items).toHaveLength(3);
    for (const b of body.items) {
      expect(b.audio_url).toMatch(/^https:\/\//);
      expect(b.narrator_intro).toBeTruthy();
      expect(b).not.toHaveProperty('silent');
      expect(b).not.toHaveProperty('muted');
    }
  });
});

describe('listening and silent reading are counted apart', () => {
  const play = (t: ReturnType<typeof newTally>, fromMs: number, toMs: number, silent: boolean) => {
    for (let ms = fromMs; ms <= toMs; ms += 250) tallyTick(t, { timeMs: ms, playing: true, simulated: false, silent });
  };

  it('a silent read is a read, never a listen', () => {
    const t = newTally('pod', 20_000);
    play(t, 0, 8_000, true);
    const out = tallyLeave(t);
    expect(out.listen).toBeNull();
    expect(out.read).toEqual({ ms: 8_000, completed: false });
  });

  it('a silent read to the end is a completed read, reported once', () => {
    const t = newTally('pod', 20_000);
    play(t, 0, 20_000, true);
    const end = tallyEnd(t, true);
    expect(end.listen).toBeNull();
    expect(end.read).toEqual({ ms: 20_000, completed: true });
    expect(tallyEnd(t, true).read).toBeNull();
    expect(tallyLeave(t)).toEqual({ listen: null, read: null });
  });

  it('ignores a glance', () => {
    const t = newTally('pod', 20_000);
    play(t, 0, 1_000, true);
    expect(tallyLeave(t)).toEqual({ listen: null, read: null });
  });

  it('turning sound on part-way: only what was heard is the listen', () => {
    const t = newTally('pod', 20_000);
    play(t, 0, 5_000, true);
    play(t, 5_000, 20_000, false);
    const end = tallyEnd(t, false);
    // 15 of 20 seconds heard: a listen, but not a completed one.
    expect(end.listen).toEqual({ ms: 15_000, completed: false });
    expect(end.read).toBeNull();
    // What was read before the sound came on is still a read, reported when the pod is left.
    expect(tallyLeave(t)).toEqual({ listen: null, read: { ms: 5_000, completed: false } });
  });

  it('sound on almost at once still makes a completed listen', () => {
    const t = newTally('pod', 20_000);
    play(t, 0, 1_000, true);
    play(t, 1_000, 20_000, false);
    expect(tallyEnd(t, false).listen).toEqual({ ms: 19_000, completed: true });
  });

  it('listening with sound is unchanged', () => {
    const t = newTally('pod', 20_000);
    play(t, 0, 6_000, false);
    expect(tallyLeave(t)).toEqual({ listen: { ms: 6_000, completed: false }, read: null });
  });

  it('seeks and paused time count as neither', () => {
    const t = newTally('pod', 60_000);
    play(t, 0, 3_000, true);
    tallyTick(t, { timeMs: 40_000, playing: true, simulated: false, silent: true });
    tallyTick(t, { timeMs: 40_500, playing: false, simulated: false, silent: true });
    expect(t.readMs).toBe(3_000);
  });
});

describe('caption size', () => {
  it('is Standard unless a known size was saved', () => {
    expect(parseCaptionSize(null)).toBe('standard');
    expect(parseCaptionSize('large')).toBe('large');
    expect(parseCaptionSize('off')).toBe('off');
    expect(parseCaptionSize('huge')).toBe('standard');
  });
});

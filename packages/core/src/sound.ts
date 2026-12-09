/**
 * Sound on or off in the feed.
 *
 * The scrolling feed starts silent, with big captions, for someone new: they tap for sound, and
 * from then on every pod plays with sound until they turn it off again. The choice is remembered
 * on the device.
 *
 * That default is only for a feed someone is looking at. Anything audio-led is never silent and
 * never asks: smart speakers, glasses and headsets, paired devices, hands-free mode, the narrator,
 * voice commands, and a phone with a screen reader running. There the captions never stand in for
 * the audio. This file is the one place that rule lives; the website and the app both ask it.
 */
import type { DeviceKind, ListenSource } from './types';

export type SoundPref = 'on' | 'off';

/** The stored choice, or null when nothing (valid) is stored. */
export function parseSoundPref(raw: string | null | undefined): SoundPref | null {
  return raw === 'on' || raw === 'off' ? raw : null;
}

export interface SoundContext {
  /** What this person last chose on this device, if anything. */
  stored?: SoundPref | null;
  /** A headset or glasses browser, or the app's hands-free mode. */
  handsFree?: boolean;
  /** A screen reader is running (where that can be known). */
  screenReader?: boolean;
  /** The narrator that announces each speaker is on. */
  narrator?: boolean;
  /** Playback was asked for by voice. */
  voice?: boolean;
  /** The paired device or surface asking, when it isn't a phone or computer screen. */
  device?: DeviceKind | ListenSource | null;
}

export type SoundReason = 'audio_first' | 'remembered_on' | 'remembered_off' | 'new_visitor';

export interface SoundDecision {
  /** Play with sound. */
  sound: boolean;
  /** The surface is audio-led: sound is on whatever is stored, and there's no silent mode to fall into. */
  audioFirst: boolean;
  reason: SoundReason;
}

const AUDIO_FIRST_DEVICES: ReadonlySet<string> = new Set(['alexa', 'glasses', 'vr']);

/** Smart speakers, glasses and headsets: there may be no screen to read at all. */
export function isAudioFirstDevice(device: DeviceKind | ListenSource | string | null | undefined): boolean {
  return !!device && AUDIO_FIRST_DEVICES.has(device);
}

export function isAudioFirst(ctx: SoundContext): boolean {
  return !!(ctx.handsFree || ctx.screenReader || ctx.narrator || ctx.voice || isAudioFirstDevice(ctx.device));
}

/** Whether a pod should start with sound, and why. */
export function soundDecision(ctx: SoundContext): SoundDecision {
  if (isAudioFirst(ctx)) return { sound: true, audioFirst: true, reason: 'audio_first' };
  if (ctx.stored === 'on') return { sound: true, audioFirst: false, reason: 'remembered_on' };
  if (ctx.stored === 'off') return { sound: false, audioFirst: false, reason: 'remembered_off' };
  return { sound: false, audioFirst: false, reason: 'new_visitor' };
}

/**
 * What tapping for sound (or the speaker button) should store. Turning sound on or off on a screen
 * is always remembered. On an audio-led surface nothing changes: there is no silent mode to choose.
 */
export function nextSoundPref(ctx: SoundContext, wantSound: boolean): SoundPref | null {
  if (isAudioFirst(ctx)) return null;
  return wantSound ? 'on' : 'off';
}

/**
 * The browser refused to start sound before a tap (its autoplay rule) although sound is wanted.
 * A screen keeps the captions running and takes the next tap anywhere as the go-ahead; an
 * audio-led surface waits for its usual start gesture instead, because silent captions are no use
 * to someone who isn't looking.
 */
export function whenSoundBlocked(ctx: SoundContext): 'captions_until_tap' | 'wait_for_start' {
  return ctx.handsFree || isAudioFirstDevice(ctx.device) ? 'wait_for_start' : 'captions_until_tap';
}

/**
 * What a tap on the pod itself does (not on its buttons, links or scrubber).
 *  - Sound off: the tap is "tap for sound". It turns the sound on where the captions are, the same
 *    as the pill; on the end card of a pod read silently it starts the pod over, with sound.
 *  - Sound on: it pauses or plays, as it always has.
 */
export type PodTap = 'sound_on' | 'sound_on_replay' | 'toggle';
export function podTap(state: { silent: boolean; ended?: boolean }): PodTap {
  if (!state.silent) return 'toggle';
  return state.ended ? 'sound_on_replay' : 'sound_on';
}

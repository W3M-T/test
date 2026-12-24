import { describe, expect, it } from 'vitest';
import { segmentWords } from '../src/big-captions';
import demoMedia from '../src/demo-media.json';
import { drawSpeaker, SPEAKER_FPS, speakerMotion, speakerPoseAt, syllables, trackFromSamples, trackFromWords } from '../src/speaker';
import { TOPICS } from '../src/topics';

const RATE = 16_000;
/** Seconds of a voice-like tone, on for `on` s and off for `off` s. */
function tone(seconds: number, hz: number, on = 0.3, off = 0.3, level = 0.4) {
  const s = new Float32Array(seconds * RATE);
  for (let i = 0; i < s.length; i++) if ((i / RATE) % (on + off) < on) s[i] = level * Math.sin((2 * Math.PI * hz * i) / RATE);
  return s;
}

describe('the speaker’s movement', () => {
  it('pushes out on sound, sinks back in the gaps and never snaps', () => {
    const m = speakerMotion(trackFromSamples(tone(6, 220), RATE));
    const at = (ms: number) => speakerPoseAt(m, ms).x;
    for (const start of [600, 1200, 1800, 2400]) {
      expect(at(start + 200)).toBeGreaterThan(0.7);
      expect(at(start + 500)).toBeLessThan(0.25);
    }
    for (let f = 1; f < m.x.length; f++) expect(Math.abs(m.x[f]! - m.x[f - 1]!)).toBeLessThan(0.25);
    expect(Math.max(...m.x)).toBeLessThan(1.3);
    expect(Math.min(...m.x)).toBeGreaterThan(-0.3);
  });
  it('tells a voice from a hiss', () => {
    const both = tone(4, 220, 0.3, 0.7);
    const s = tone(4, 5000, 0.3, 0.7);
    for (let i = RATE / 2; i < both.length; i++) both[i]! += s[i - RATE / 2]!;
    const t = trackFromSamples(both, RATE);
    const voice = Math.round(1.15 * SPEAKER_FPS);
    const hiss = Math.round(1.65 * SPEAKER_FPS);
    expect(t.push[voice]).toBeGreaterThan(0.8);
    expect(t.push[hiss]).toBeLessThan(0.2);
    expect(t.hiss[hiss]).toBeGreaterThan(0.8);
    expect(t.hiss[voice]).toBeLessThan(0.2);
  });
  it('stays still for silence, for nothing at all, and outside the pod', () => {
    const quiet = speakerMotion(trackFromSamples(new Float32Array(RATE), RATE));
    expect(Math.max(...quiet.x)).toBe(0);
    expect(trackFromSamples(new Float32Array(0), RATE).push.length).toBe(1);
    expect(speakerMotion(trackFromWords([], [], 0)).x.length).toBe(1);
    expect(speakerPoseAt(null, 500)).toEqual({ x: 0, glow: 0, buzz: 0 });
    const m = speakerMotion(trackFromSamples(tone(1, 220), RATE));
    for (const ms of [-10, 5000, NaN]) expect(speakerPoseAt(m, ms).x).toBe(0);
  });
  it('without the sound, moves on the words the captions show', () => {
    const words = [{ start: 500, end: 900, text: 'hello' }, { start: 2000, end: 2300, text: 'cat.' }];
    const t = trackFromWords(words, [1, 1, 1, 1], 3000);
    const at = (ms: number) => t.push[Math.round((ms / 1000) * SPEAKER_FPS)]!;
    expect(at(600)).toBeGreaterThan(0.7);
    expect(at(2130)).toBeGreaterThan(0.7);
    expect(at(1500)).toBe(0);
    expect(['cat', 'hello', 'immediately', 'love', 'mm', '4am'].map(syllables)).toEqual([1, 2, 5, 1, 1, 1]);
  });
  it('works for every demo pod', () => {
    for (const d of Object.values(demoMedia)) {
      const m = speakerMotion(trackFromWords(d.transcript_segments.flatMap(segmentWords), d.waveform, d.duration_ms));
      expect(m.x.length).toBe(Math.floor((d.duration_ms / 1000) * SPEAKER_FPS) + 1);
      expect(Math.max(...m.x)).toBeGreaterThan(0.4);
    }
  });
});

describe('the speaker’s picture', () => {
  it('paints with valid colours, sizes and stops for every topic and pose', () => {
    for (const { hue } of TOPICS) {
      for (const x of [-0.5, 0, 0.6, 1.4]) {
        const circles = drawSpeaker(hue, { x, glow: Math.max(0, x), buzz: 1 }, 200, 200, 120);
        expect(circles.length).toBeLessThan(90);
        for (const c of circles) {
          for (const v of [c.x, c.y, c.r, c.alpha]) expect(Number.isFinite(v)).toBe(true);
          expect(c.r).toBeGreaterThan(0);
          if (!('fill' in c)) { expect(c.stroke).toMatch(/^#[0-9a-f]{6}$/); continue; }
          if (typeof c.fill === 'string') continue;
          for (const [at, color] of c.fill.stops) {
            expect(at).toBeGreaterThanOrEqual(0);
            expect(at).toBeLessThanOrEqual(1);
            expect(color).toMatch(/^#[0-9a-f]{6}$/);
          }
        }
      }
    }
  });
});

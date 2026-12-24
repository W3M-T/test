/**
 * The pod speaker: a round loudspeaker in the pod's topic colour whose cone moves with the voice.
 * Everything here is plain numbers, with no picture, video or library, so each client only paints.
 *
 *  - `trackFromSamples`  how hard the voice pushes and how much it hisses, 60 times a second, from
 *                        the decoded recording.
 *  - `trackFromWords`    the same from the caption timings and the stored waveform, for when the
 *                        audio isn't there (sound off, or a file that can't be decoded).
 *  - `speakerMotion`     the cone's position for every frame: a weight on a damped spring, so it
 *                        leans out on loud words, sinks back in the gaps and never snaps.
 *  - `drawSpeaker`       the picture for one moment, as a list of circles.
 */

/** Frames per second of a track and of the motion made from it. */
export const SPEAKER_FPS = 60;

export interface SpeakerTrack {
  /** 0–1, loudness of the voice's body (80–900 Hz). */
  push: Float32Array;
  /** 0–1, loudness of sharp sounds like "s" and "t" (3 kHz up). */
  hiss: Float32Array;
}

/** The speaker at one moment. */
export interface SpeakerPose {
  /** How far the cone is out: 0 at rest, about 1 on the loudest words. */
  x: number;
  /** Glow, 0–1: quick to rise, slow to fade. */
  glow: number;
  /** Rib blur, 0–1. */
  buzz: number;
}

export const SPEAKER_REST: Readonly<SpeakerPose> = { x: 0, glow: 0, buzz: 0 };

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// ------------------------------------------------------------------ tracks
/** One second-order filter pass (Butterworth), in place. */
function biquad(s: Float32Array, rate: number, hz: number, kind: 'low' | 'high') {
  const w = (2 * Math.PI * Math.min(hz, rate * 0.45)) / rate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / Math.SQRT2;
  const a0 = 1 + alpha;
  const b1 = (kind === 'low' ? 1 - cos : -(1 + cos)) / a0;
  const b0 = Math.abs(b1) / 2;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < s.length; i++) {
    const x = s[i]!;
    const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    s[i] = y;
  }
}

/** Loudness in a ±18 ms window, 60 times a second, scaled so the pod's own loud words reach 1. */
function loudness(s: Float32Array, rate: number, frames: number, curve: number): Float32Array {
  const half = Math.round(rate * 0.018);
  const out = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    const at = Math.round((f / SPEAKER_FPS) * rate);
    const from = Math.max(0, at - half);
    const to = Math.min(s.length, at + half);
    let sum = 0;
    for (let i = from; i < to; i++) sum += s[i]! * s[i]!;
    out[f] = to > from ? Math.sqrt(sum / (to - from)) : 0;
  }
  const top = Float32Array.from(out).sort()[Math.floor((frames - 1) * 0.96)] ?? 0;
  // A silent recording stays still rather than having its noise blown up.
  if (top < 1e-4) return out.fill(0);
  for (let f = 0; f < frames; f++) out[f] = clamp(out[f]! / top, 0, 1) ** curve;
  return out;
}

/** The track for a decoded recording (one channel). */
export function trackFromSamples(samples: Float32Array, rate: number): SpeakerTrack {
  const frames = Math.floor((samples.length / rate) * SPEAKER_FPS) + 1;
  const body = Float32Array.from(samples);
  biquad(body, rate, 80, 'high');
  biquad(body, rate, 900, 'low');
  biquad(body, rate, 900, 'low');
  const sharp = Float32Array.from(samples);
  biquad(sharp, rate, 3000, 'high');
  biquad(sharp, rate, 3000, 'high');
  return { push: loudness(body, rate, frames, 0.8), hiss: loudness(sharp, rate, frames, 1) };
}

/** Roughly how many beats a word is said in. */
export function syllables(word: string): number {
  const w = word.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '');
  if (!w) return 1;
  const groups = w.replace(/([^aeiouyl])e$/, '$1').match(/[aeiouy]+/g);
  return Math.max(1, groups?.length ?? 1);
}

/**
 * A stand-in track when the sound itself isn't there: one push for each beat of each word, at the
 * time the captions say it, as loud as the stored waveform is just then.
 */
export function trackFromWords(
  words: readonly { start: number; end: number; text: string }[], peaks: readonly number[], durationMs: number,
): SpeakerTrack {
  const frames = Math.max(1, Math.floor((Math.max(0, durationMs) / 1000) * SPEAKER_FPS) + 1);
  const push = new Float32Array(frames);
  const hiss = new Float32Array(frames);
  const top = Math.max(0.01, ...peaks);
  const loud = (ms: number) => {
    if (peaks.length === 0 || durationMs <= 0) return 0.8;
    const i = clamp(Math.floor((ms / durationMs) * peaks.length), 0, peaks.length - 1);
    return 0.45 + 0.55 * ((peaks[i] ?? 0) / top);
  };
  const frame = (ms: number) => (ms / 1000) * SPEAKER_FPS;
  for (const w of words) {
    if (!(w.end >= w.start)) continue;
    // A word stretched over a pause is still said at speaking pace.
    const beats = syllables(w.text);
    const span = Math.min(Math.max(w.end - w.start, 90), beats * 320);
    for (let b = 0; b < beats; b++) {
      const from = w.start + (span * b) / beats;
      const to = from + span / beats;
      const level = loud((from + to) / 2);
      for (let f = Math.max(0, Math.ceil(frame(from))); f <= frame(to) && f < frames; f++) {
        const u = (f - frame(from)) / Math.max(1e-6, frame(to) - frame(from));
        push[f] = Math.max(push[f]!, level * (0.22 + 0.78 * Math.sin(Math.PI * clamp(u, 0, 1) ** 0.8)));
      }
    }
    if (/^(s|ch|t|f|z)/i.test(w.text)) {
      for (let f = Math.max(0, Math.round(frame(w.start))); f < frame(w.start + 70) && f < frames; f++) hiss[f] = 0.6;
    }
  }
  return { push, hiss };
}

// ------------------------------------------------------------------ motion
/** The spring: loose enough to feel heavy, damped enough not to wobble. */
const SPRING = 2 * Math.PI * 2.8;
const DAMPING = 0.55;
/** It answers this much late, so the push is read early by the same amount and the two line up. */
const LEAD_FRAMES = 0.055 * SPEAKER_FPS;

export interface SpeakerMotion { x: Float32Array; glow: Float32Array; buzz: Float32Array }

const sample = (a: Float32Array, f: number) => {
  if (!(f >= 0) || f > a.length - 1) return 0;
  const i = Math.floor(f);
  const v = a[i] ?? 0;
  return v + ((a[i + 1] ?? v) - v) * (f - i);
};

/** Work the whole pod out once. After this a frame is a lookup, so seeking and 2× just work. */
export function speakerMotion(track: SpeakerTrack): SpeakerMotion {
  const n = track.push.length;
  const m: SpeakerMotion = { x: new Float32Array(n), glow: new Float32Array(n), buzz: new Float32Array(n) };
  const STEPS = 4;
  const dt = 1 / (SPEAKER_FPS * STEPS);
  let x = 0, v = 0, glow = 0, buzz = 0;
  for (let f = 0; f < n; f++) {
    const push = sample(track.push, f + LEAD_FRAMES);
    const hiss = track.hiss[f] ?? 0;
    for (let k = 0; k < STEPS; k++) {
      v += (SPRING * SPRING * (push - x) - 2 * DAMPING * SPRING * v) * dt;
      x += v * dt;
      glow += (push - glow) * Math.min(1, dt * (push > glow ? 14 : 4));
      buzz += (hiss - buzz) * Math.min(1, dt * 38);
    }
    m.x[f] = x;
    m.glow[f] = glow;
    m.buzz[f] = buzz;
  }
  return m;
}

/** Where the speaker is at `ms`. Outside the pod it's at rest. */
export function speakerPoseAt(m: SpeakerMotion | null | undefined, ms: number): SpeakerPose {
  if (!m) return { ...SPEAKER_REST };
  const f = (ms / 1000) * SPEAKER_FPS;
  return { x: sample(m.x, f), glow: sample(m.glow, f), buzz: sample(m.buzz, f) };
}

// ------------------------------------------------------------------ picture
/** [offset 0–1, #rrggbb, opacity 0–1] */
export type SpeakerStop = readonly [offset: number, color: string, alpha: number];
export type SpeakerFill =
  | string
  | { kind: 'linear'; x0: number; y0: number; x1: number; y1: number; stops: SpeakerStop[] }
  /** `fx`, `fy`: where the light sits; the outer circle is `cx`, `cy`, `r`. */
  | { kind: 'radial'; cx: number; cy: number; r: number; fx: number; fy: number; stops: SpeakerStop[] };
export type SpeakerCircle =
  | { x: number; y: number; r: number; alpha: number; fill: SpeakerFill }
  | { x: number; y: number; r: number; alpha: number; stroke: string; width: number };

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function hex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const S = clamp(s, 0, 100) / 100;
  const L = clamp(l, 0, 100) / 100;
  const f = (k: number) => {
    const q = (k + hue / 30) % 12;
    return Math.round(255 * (L - S * Math.min(L, 1 - L) * Math.max(-1, Math.min(q - 3, 9 - q, 1)))).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/** Light comes from the top left. */
const LX = -0.6;
const LY = -0.8;
/** How far the glow reaches, in speaker radii: leave this much room around it. */
export const SPEAKER_REACH = 1.62;

/** The circles to paint, back to front, for a speaker of radius `R` centred on `cx`, `cy`. */
export function drawSpeaker(hue: number, pose: SpeakerPose, cx: number, cy: number, R: number): SpeakerCircle[] {
  const out: SpeakerCircle[] = [];
  const d = clamp(pose.x, -0.3, 1.25) * 0.34;
  const g = clamp(pose.glow, 0, 1);
  const buzz = clamp(pose.buzz, 0, 1);
  const shift = hue > 300 ? -12 : 14;
  const topic = hex(hue, 90, 66);
  // Depth: nearer parts are drawn larger, and slightly down and to the right.
  const near = (z: number) => 2.6 / (2.6 - z);
  const X = (z: number) => cx + R * z * 0.1;
  const Y = (z: number) => cy + R * z * 0.17;
  const disc = (x: number, y: number, r: number, fill: SpeakerFill) => out.push({ x, y, r, alpha: 1, fill });
  const ring = (x: number, y: number, r: number, width: number, stroke: string, alpha: number) => out.push({ x, y, r, width, stroke, alpha });
  const lit = (x: number, y: number, r: number, from: string, to: string): SpeakerFill => ({
    kind: 'linear', x0: x + LX * r, y0: y + LY * r, x1: x - LX * r, y1: y - LY * r, stops: [[0, from, 1], [1, to, 1]],
  });
  const halo = (x: number, y: number, r: number, stops: SpeakerStop[]): SpeakerFill => ({ kind: 'radial', cx: x, cy: y, r, fx: x, fy: y, stops });

  // Light thrown on the screen behind, stronger as the voice gets louder, then the speaker's shadow.
  disc(cx, cy, R * SPEAKER_REACH, halo(cx, cy, R * SPEAKER_REACH, [[0, topic, 0.34 + 0.36 * g], [0.6, topic, 0.2 + 0.26 * g], [0.76, topic, 0.05 + 0.09 * g], [1, topic, 0]]));
  disc(cx, cy + R * 0.05, R * 1.05, halo(cx, cy + R * 0.05, R * 1.05, [[0, '#000000', 0.8], [0.92, '#000000', 0.7], [1, '#000000', 0]]));
  // Metal frame, a thin line in the topic colour, six screws.
  disc(cx, cy, R, lit(cx, cy, R, '#5a5a63', '#111114'));
  disc(cx, cy, R * 0.982, lit(cx, cy, R, '#2b2b30', '#1b1b1f'));
  ring(cx, cy, R * 0.872, R * 0.016, topic, 0.55 + 0.45 * g);
  for (let k = 0; k < 6; k++) {
    const a = ((k + 0.5) * Math.PI) / 3;
    const x = cx + Math.cos(a) * R * 0.925;
    const y = cy + Math.sin(a) * R * 0.925;
    disc(x, y, R * 0.034, lit(x, y, R * 0.034, '#0a0a0c', '#4a4a52'));
    disc(x, y, R * 0.026, lit(x, y, R * 0.026, '#8d8d98', '#3a3a41'));
    disc(x, y, R * 0.011, '#0c0c0e');
  }
  // Rubber surround: a half roll from the frame to the cone's edge, stretched as the cone moves.
  const edge = 0.665 * near(d);
  for (let i = 0; i < 11; i++) {
    const u = i / 10;
    const x = lerp(cx, X(d), u);
    const y = lerp(cy, Y(d), u);
    const r = R * lerp(0.862, edge, u);
    const n = Math.cos(u * Math.PI);
    const l = 7 + Math.sin(u * Math.PI) * 7;
    disc(x, y, r, lit(x, y, r, hex(hue, 22, l + 9 * n), hex(hue, 22, l - 7 * n)));
  }
  // The cone: a bowl, so the light lands on the far side of it.
  const wall = (u: number) => { const z = d - 0.46 * u; return { x: X(z), y: Y(z), r: R * lerp(0.655, 0.25, u) * near(z) }; };
  for (let i = 0; i < 22; i++) {
    const u = i / 21;
    const { x, y, r } = wall(u);
    const l = lerp(1, 0.62, u) * (1 + 0.16 * pose.x) * (i % 2 ? 1 : 0.965);
    const h = hue + shift * (1 - u);
    disc(x, y, r, {
      kind: 'linear', x0: x + LX * r, y0: y + LY * r, x1: x - LX * r, y1: y - LY * r,
      stops: [[0, hex(h, 82, 25 * l), 1], [0.45, hex(h, 84, 42 * l), 1], [1, hex(hue, 88, 64 * l), 1]],
    });
  }
  // Pressed ribs, blurred while the cone buzzes.
  const blur = R * 0.011 * buzz;
  const copies = blur > 0.25 ? [-1, 0, 1] : [0];
  for (const u of [0.16, 0.38, 0.6]) {
    const { x, y, r } = wall(u);
    for (const k of copies) {
      ring(x, y, r + k * blur, R * 0.012, '#000000', k ? 0.1 : copies.length > 1 ? 0.17 : 0.24);
      ring(x, y, r + k * blur - R * 0.012, R * 0.006, topic, k ? 0.1 : 0.28);
    }
  }
  // Dust cap: a dome in the middle, with its shadow on the cone.
  const zc = d - 0.34;
  const kx = X(zc);
  const ky = Y(zc);
  const kr = R * 0.285 * near(zc);
  disc(kx + kr * 0.1, ky + kr * 0.16, kr * 1.16, halo(kx + kr * 0.1, ky + kr * 0.16, kr * 1.16, [[0, '#000000', 0.55], [0.82, '#000000', 0.42], [1, '#000000', 0]]));
  disc(kx, ky, kr, {
    kind: 'radial', cx: kx, cy: ky, r: kr * 1.02, fx: kx + LX * kr * 0.42, fy: ky + LY * kr * 0.42,
    stops: [[0, hex(hue, 92, 76 + 6 * g), 1], [0.35, hex(hue, 88, 60 + 5 * g), 1], [0.8, hex(hue + shift, 82, 34), 1], [1, hex(hue + shift, 80, 22), 1]],
  });
  const sx = kx + LX * kr * 0.42;
  const sy = ky + LY * kr * 0.44;
  disc(sx, sy, kr * 0.34, halo(sx, sy, kr * 0.34, [[0, hex(hue, 95, 94), 0.55 + 0.3 * g], [1, hex(hue, 95, 80), 0]]));
  return out;
}

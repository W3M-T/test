'use client';
/**
 * Audio-first feedback for screenless use: short earcons for actions and an optional
 * narrator (speechSynthesis) that announces each blurb.
 */
let ctx: AudioContext | null = null;

function audioCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  return ctx;
}

const EARCONS = {
  like: [660, 990],
  save: [520, 780],
  follow: [440, 660, 880],
  ok: [880],
  listen: [740, 988],
  error: [300, 220],
  /** Recording starts now (played before the mic opens, so it isn't in the take). */
  'rec-start': [523, 784],
  'rec-stop': [784, 523],
} as const;

export type Earcon = keyof typeof EARCONS;

let earconsOn = true;
/** Your "Sound effects" setting (lib/settings.ts). Off, earcons stay silent. */
export function setEarconsEnabled(on: boolean) { earconsOn = on; }

export function earcon(kind: Earcon) {
  if (!earconsOn) return;
  const c = audioCtx();
  if (!c) return;
  if (c.state === 'suspended') void c.resume();
  const notes = EARCONS[kind];
  notes.forEach((freq, i) => {
    const t = c.currentTime + i * 0.085;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.16, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain).connect(c.destination);
    osc.start(t);
    osc.stop(t + 0.18);
  });
}

/** Resolves after the earcon has played, so the mic can open without recording it. */
export function earconThen(kind: Earcon, gapMs = 250): Promise<void> {
  if (!earconsOn) return Promise.resolve();
  earcon(kind);
  return new Promise((r) => setTimeout(r, EARCONS[kind].length * 85 + gapMs));
}

/** Speak a line; resolves when done (or after a safety timeout). */
export function say(text: string, opts: { rate?: number } = {}): Promise<void> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text) return Promise.resolve();
  return new Promise((resolve) => {
    const u = new SpeechSynthesisUtterance(text);
    u.rate = opts.rate ?? 1.05;
    u.lang = 'en-US';
    const done = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(done, Math.min(12_000, 1500 + text.length * 90));
    u.onend = done;
    u.onerror = done;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  });
}

export function stopSpeaking() {
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) window.speechSynthesis.cancel();
}

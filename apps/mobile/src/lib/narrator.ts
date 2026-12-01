import * as Speech from 'expo-speech';

/** Speak a short line (narrator intros, "who is this", confirmations). Resolves when done. */
export function say(text: string, opts: { rate?: number } = {}): Promise<void> {
  return new Promise((resolve) => {
    if (!text) return resolve();
    let settled = false;
    const done = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    try {
      Speech.speak(text, { rate: opts.rate ?? 1.02, pitch: 1, onDone: done, onStopped: done, onError: done });
      // Safety net: some engines never fire onDone.
      setTimeout(done, Math.min(12_000, 1500 + text.length * 80));
    } catch {
      done();
    }
  });
}

export function hush() {
  Speech.stop().catch(() => {});
}

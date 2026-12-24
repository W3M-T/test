/** Turns a decoded recording into the speaker's movement, away from the page's own thread. */
import { speakerMotion, trackFromSamples } from '@poddn/core/speaker';

self.onmessage = (e: MessageEvent<{ samples: Float32Array; rate: number }>) => {
  const m = speakerMotion(trackFromSamples(e.data.samples, e.data.rate));
  self.postMessage(m, { transfer: [m.x, m.glow, m.buzz].map((a) => a.buffer as ArrayBuffer) });
};

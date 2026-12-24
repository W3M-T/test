'use client';
/**
 * How the speaker moves for a pod (components/Speaker.tsx).
 *
 * With the sound on it follows the recording itself: the file is decoded once in the background,
 * off the main thread, and turned into a movement for every frame. Until that's ready, with the
 * sound off (when no audio is downloaded), or if the file can't be decoded, it follows the caption
 * timings and the stored waveform instead.
 */
import { segmentWords, speakerMotion, trackFromWords, type BlurbCard, type SpeakerMotion } from '@poddn/core';
import { useEffect, useMemo, useState } from 'react';
import { resolveAudioUrl } from './audio';

/** Enough for the voice and the "s" sounds, and a third of the samples to go through. */
const RATE = 16_000;
const KEEP = 6;
const cache = new Map<string, Promise<SpeakerMotion | null>>();

function inWorker(samples: Float32Array<ArrayBuffer>): Promise<SpeakerMotion> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./speaker.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<SpeakerMotion>) => { resolve(e.data); w.terminate(); };
    w.onerror = () => { reject(new Error('speaker worker failed')); w.terminate(); };
    w.postMessage({ samples, rate: RATE }, [samples.buffer]);
  });
}

async function decode(url: string): Promise<SpeakerMotion | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    // Decoding with an offline context makes no sound and needs no tap.
    const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await res.arrayBuffer());
    return await inWorker(audio.getChannelData(0).slice());
  } catch {
    return null;
  }
}

function soundMotion(url: string): Promise<SpeakerMotion | null> {
  let hit = cache.get(url);
  if (!hit) {
    hit = decode(url);
    cache.set(url, hit);
    if (cache.size > KEEP) cache.delete(cache.keys().next().value!);
    // A failed load isn't remembered: the next play tries again.
    void hit.then((m) => { if (!m) cache.delete(url); });
  }
  return hit;
}

/** `on`: this pod is the one playing (or paused). `loud`: with the sound on. */
export function useSpeakerMotion(blurb: BlurbCard, on: boolean, loud: boolean): SpeakerMotion | null {
  const { transcript_segments: segments, waveform, duration_ms } = blurb;
  const url = resolveAudioUrl(blurb.audio_url);
  const [heard, setHeard] = useState<{ url: string; motion: SpeakerMotion } | null>(null);

  const spoken = useMemo(
    () => (on ? speakerMotion(trackFromWords(segments.flatMap(segmentWords), waveform, duration_ms)) : null),
    [on, segments, waveform, duration_ms],
  );

  useEffect(() => {
    if (!on || !loud || !url) return;
    // On a data saver, don't fetch the file a second time for this.
    if ((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let live = true;
    // Swiping past isn't listening: wait until it's stayed on this pod for a moment.
    const settle = setTimeout(() => {
      void soundMotion(url).then((motion) => { if (live && motion) setHeard({ url, motion }); });
    }, 600);
    return () => { live = false; clearTimeout(settle); };
  }, [on, loud, url]);

  if (!on) return null;
  return loud && heard && heard.url === url ? heard.motion : spoken;
}

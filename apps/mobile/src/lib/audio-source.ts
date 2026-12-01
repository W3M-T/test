import type { AudioSource } from 'expo-audio';
import { DEMO_AUDIO } from './demo-audio';

/** Turn a blurb's audio_url into something expo-audio can play. */
export function audioSourceFor(url: string | null | undefined): AudioSource {
  if (!url) return null;
  const demo = DEMO_AUDIO[url];
  if (demo !== undefined) return demo;
  return { uri: url };
}

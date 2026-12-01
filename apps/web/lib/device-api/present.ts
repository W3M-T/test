import { narratorIntro, toGlanceCard, type BlurbCard, type DeviceBlurb } from '@poddn/core';
import { resolveAudioUrl } from '../audio';

/** BlurbCard → DeviceBlurb: absolute audio URL + HUD glance card + narrator line + share URL. */
export function toDeviceBlurb(b: BlurbCard, siteUrl: string): DeviceBlurb {
  return {
    ...b,
    audio_url: resolveAudioUrl(b.audio_url, siteUrl),
    glance: toGlanceCard(b),
    narrator_intro: narratorIntro(b),
    share_url: `${siteUrl}/b/${b.id}`,
  };
}

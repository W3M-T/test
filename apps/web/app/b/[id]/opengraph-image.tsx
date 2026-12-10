// og-layout: 2 (keep in step with OG_LAYOUT_VERSION in lib/og/layout.ts, which explains why)
import { BRAND, brandHue, formatDuration, getTopic, nameOf } from '@poddn/core';
import { OG_SIZE } from '@/lib/og/layout';
import { podOg } from '@/lib/og/pod';
import { getReadStore } from '@/lib/store';

export const size = OG_SIZE;
export const contentType = 'image/png';
export const alt = `A pod on ${BRAND.name}`;

export default async function Image({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const b = await getReadStore().blurb(id).catch(() => null);
  const who = b ? nameOf(b.author, b.is_anonymous) : BRAND.name;
  return podOg({
    title: b?.title ?? BRAND.tagline,
    meta: [who, b?.topic ? getTopic(b.topic)?.name : null, b ? formatDuration(b.duration_ms) : null].filter(Boolean).join(' · '),
    waveform: b?.waveform,
    hue: getTopic(b?.topic)?.hue ?? brandHue,
  });
}

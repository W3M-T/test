// og-layout: 2 (keep in step with OG_LAYOUT_VERSION in lib/og/layout.ts, which explains why)
import { BRAND } from '@poddn/core';
import { marketingPageOrThrow } from '@/lib/marketing';
import { brandOg, ogSize } from '@/lib/og/marketing';

export const size = ogSize;
export const contentType = 'image/png';
export const alt = `${BRAND.name}: voice-first social`;

export default function Image() {
  const page = marketingPageOrThrow('/public-voice-notes');
  return brandOg({ eyebrow: page.eyebrow, lines: page.h1 });
}

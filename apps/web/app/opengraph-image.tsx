// og-layout: 2 (keep in step with OG_LAYOUT_VERSION in lib/og/layout.ts, which explains why)
import { BRAND } from '@poddn/core';
import { brandOg, ogSize } from '@/lib/og/marketing';

export const size = ogSize;
export const contentType = 'image/png';
export const alt = `${BRAND.name}: ${BRAND.tagline}`;

export default function Image() {
  return brandOg({ eyebrow: 'The voice-first parenting network', lines: ['It takes a village.', 'Here’s yours.'] });
}

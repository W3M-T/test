import { BRAND } from '@poddn/core';
import { brandOg, ogSize } from '@/lib/og/marketing';

export const size = ogSize;
export const contentType = 'image/png';
export const alt = `${BRAND.name}: ${BRAND.tagline}`;

export default function Image() {
  return brandOg({ eyebrow: 'Micro-podcasting for everyone', lines: ['Everybody has', 'an audience.'] });
}

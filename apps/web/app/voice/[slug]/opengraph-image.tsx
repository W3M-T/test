// og-layout: 2 (keep in step with OG_LAYOUT_VERSION in lib/og/layout.ts, which explains why)
import { BRAND } from '@poddn/core';
import { marketingPageOrThrow, slugsIn } from '@/lib/marketing';
import { brandOg, ogSize } from '@/lib/og/marketing';

export const size = ogSize;
export const contentType = 'image/png';
export const alt = `${BRAND.name}: voice-first social`;

export function generateStaticParams() {
  return slugsIn('voice');
}

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const page = marketingPageOrThrow(`/voice/${(await params).slug}`);
  return brandOg({ eyebrow: page.eyebrow, lines: page.h1 });
}

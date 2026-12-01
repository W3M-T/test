import { BRAND, colors } from '@poddn/core';
import type { MetadataRoute } from 'next';

// Installable on Meta Quest (Browser → Install app), Android and desktop.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${BRAND.name} — voices, not videos`,
    short_name: BRAND.name,
    description: BRAND.shortPitch,
    start_url: '/listen',
    scope: '/',
    display: 'standalone',
    orientation: 'any',
    background_color: colors.bg,
    theme_color: colors.bg,
    categories: ['social', 'entertainment', 'music'],
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}

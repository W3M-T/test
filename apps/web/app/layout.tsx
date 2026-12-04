import { accentGradient, BRAND, colors } from '@poddn/core';
import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import type { CSSProperties, ReactNode } from 'react';
import { publicEnv } from '@/lib/env';
import './globals.css';

const sans = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(publicEnv().siteUrl),
  title: { default: `${BRAND.name} — ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description: `${BRAND.shortPitch} Built for smart glasses, earbuds, speakers and VR first.`,
  applicationName: BRAND.name,
  appleWebApp: { capable: true, title: BRAND.name, statusBarStyle: 'black-translucent' },
  openGraph: { siteName: BRAND.name, type: 'website' },
  twitter: { card: 'summary_large_image' },
};

export const viewport: Viewport = {
  themeColor: colors.bg,
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

// Design tokens from @poddn/core → CSS variables, so web and mobile share one palette.
const tokens = {
  '--bg': colors.bg,
  '--bg-raised': colors.bgRaised,
  '--surface': colors.surface,
  '--text-2': colors.textSecondary,
  '--text-3': colors.textTertiary,
  '--glass': colors.glass,
  '--glass-strong': colors.glassStrong,
  '--glass-border': colors.glassBorder,
  '--accent': colors.accent,
  '--accent-a': accentGradient[0],
  '--accent-b': accentGradient[1],
  '--on-accent': colors.onAccent,
  '--verified': colors.verified,
} as CSSProperties;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={sans.variable} style={tokens}>
      <body>{children}</body>
    </html>
  );
}

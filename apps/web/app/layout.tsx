import { accentGradient, BRAND, colors } from '@poddn/core';
import type { Metadata, Viewport } from 'next';
import { Plus_Jakarta_Sans } from 'next/font/google';
import type { CSSProperties, ReactNode } from 'react';
import { JsonLd } from '@/components/JsonLd';
import { AppOpen } from '@/components/AppOpen';
import { VisitBeacon } from '@/components/VisitBeacon';
import { publicEnv } from '@/lib/env';
import { OG_BASE, organizationJsonLd, SITE_DESCRIPTION, siteVerification, TWITTER_BASE } from '@/lib/seo';
import { APP_STORE_ID } from '@/lib/app-store';
import './globals.css';

const sans = Plus_Jakarta_Sans({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const metadata: Metadata = {
  metadataBase: new URL(publicEnv().siteUrl),
  title: { default: `${BRAND.name} — ${BRAND.tagline}`, template: `%s · ${BRAND.name}` },
  description: SITE_DESCRIPTION,
  applicationName: BRAND.name,
  appleWebApp: { capable: true, title: BRAND.name, statusBarStyle: 'black-translucent' },
  // Safari on iPhone shows its "Open / Get" banner for the Poddn app.
  itunes: { appId: APP_STORE_ID },
  openGraph: OG_BASE,
  twitter: TWITTER_BASE,
  // Let search and answer engines show full snippets and large image previews. Pages that set
  // their own `robots` (sign-in, settings, the consoles) replace this and stay out of the index.
  robots: { index: true, follow: true, googleBot: { index: true, follow: true, 'max-snippet': -1, 'max-image-preview': 'large', 'max-video-preview': -1 } },
  verification: siteVerification(),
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
      <body>
        <JsonLd data={organizationJsonLd()} />
        {children}
        <AppOpen />
        <VisitBeacon />
      </body>
    </html>
  );
}

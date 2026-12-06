import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { GradientDefs } from '@/components/wwtb/icons';
import { WwtbGate } from '@/components/wwtb/Gate';
import { wwtbBase } from '@/lib/wwtb/host';
import './wwtb.css';

// WWTB, the team's topic board at wwtb.poddn.com (see lib/wwtb/host.ts). Private: no index, no
// social previews. Rendered per request so the proxy's CSP nonce applies.
export const metadata: Metadata = {
  title: { absolute: 'WWTB' },
  description: null,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer',
  openGraph: null,
  twitter: null,
  manifest: null,
  appleWebApp: null,
};

export const viewport: Viewport = { themeColor: '#050505' };

export default async function WwtbLayout({ children }: { children: ReactNode }) {
  const h = await headers();
  const base = wwtbBase(h.get('x-forwarded-host') ?? h.get('host'));
  return (
    <>
      <GradientDefs />
      <WwtbGate base={base}>{children}</WwtbGate>
    </>
  );
}

import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { GradientDefs } from '@/components/wwtb/icons';
import { WwtbGate } from '@/components/wwtb/Gate';
import { PwaBoot } from '@/components/wwtb/PwaBoot';
import { wwtbBase } from '@/lib/wwtb/host';
import { wwtbMetadata as baseMetadata } from '@/lib/wwtb/meta';
import './wwtb.css';

// WWTB, the team's topic board at wwtb.poddn.com (see lib/wwtb/host.ts). Private: no index, no
// social previews. Rendered per request so the proxy's CSP nonce applies.
export async function generateMetadata(): Promise<Metadata> {
  const h = await headers();
  const base = wwtbBase(h.get('x-forwarded-host') ?? h.get('host'));
  return {
    ...baseMetadata,
    // Installable: add WWTB to the home screen (Settings explains how on each device).
    manifest: `${base}/manifest.webmanifest`,
    icons: { icon: [{ url: `${base}/icons/192.png`, sizes: '192x192', type: 'image/png' }], apple: `${base}/icons/apple-180.png` },
    appleWebApp: { capable: true, title: 'WWTB', statusBarStyle: 'black-translucent' },
  };
}


export const viewport: Viewport = { themeColor: '#050505' };

export default async function WwtbLayout({ children }: { children: ReactNode }) {
  const h = await headers();
  const base = wwtbBase(h.get('x-forwarded-host') ?? h.get('host'));
  return (
    <>
      <GradientDefs />
      <PwaBoot base={base} />
      <WwtbGate base={base}>{children}</WwtbGate>
    </>
  );
}

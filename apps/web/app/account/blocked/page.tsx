import { brandHue } from '@poddn/core';
import type { Metadata } from 'next';
import { BlockedList } from '@/components/account/BlockedList';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';

export const metadata: Metadata = { title: 'Blocked accounts', description: 'See and undo the blocks on your Poddn account.', alternates: { canonical: '/account/blocked' }, robots: { index: false } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main className="center-wrap">
        <Aurora hue={brandHue} />
        <BlockedList />
      </main>
      <SiteFooter />
    </>
  );
}

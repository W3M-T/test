import { brandHue } from '@poddn/core';
import type { Metadata } from 'next';
import { ExportData } from '@/components/account/ExportData';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';

export const metadata: Metadata = { title: 'Download your data', description: 'Download a copy of everything you have shared on Poddn.', alternates: { canonical: '/account/export' } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main className="center-wrap">
        <Aurora hue={brandHue} />
        <ExportData />
      </main>
      <SiteFooter />
    </>
  );
}

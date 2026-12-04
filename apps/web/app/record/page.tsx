import { brandHue } from '@poddn/core';
import type { Metadata } from 'next';
import { AppNav } from '@/components/AppNav';
import { Recorder } from '@/components/record/Recorder';
import { SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';

export const metadata: Metadata = {
  title: 'Record a pod',
  description: 'Tap the mic and say what you think. Your pod plays for real listeners on Poddn.',
  alternates: { canonical: '/record' },
  robots: { index: false, follow: false },
};

export default function RecordPage() {
  return (
    <>
      <SiteHeader />
      <main className="center-wrap">
        <Aurora hue={brandHue} />
        <Recorder />
      </main>
      <AppNav />
    </>
  );
}

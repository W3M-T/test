import { brandHue } from '@poddn/core';
import type { Metadata } from 'next';
import { LinkForm } from '@/components/LinkForm';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';

export const metadata: Metadata = {
  title: 'Pair a device',
  description: 'Link your smart glasses, Alexa or VR headset to your Poddn account with a 6-digit code.',
};

export default async function LinkPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  return (
    <>
      <SiteHeader />
      <main className="center-wrap">
        <Aurora hue={brandHue} />
        <LinkForm initialCode={(code ?? '').replace(/\D/g, '').slice(0, 6)} />
      </main>
      <SiteFooter />
    </>
  );
}

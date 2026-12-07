import { brandHue } from '@poddn/core';
import type { Metadata } from 'next';
import { SettingsPage } from '@/components/settings/SettingsPage';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';

export const metadata: Metadata = { title: 'Settings', description: 'Your Poddn account, listening and notification settings.', alternates: { canonical: '/settings' }, robots: { index: false } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main className="center-wrap">
        <Aurora hue={brandHue} />
        <SettingsPage />
      </main>
      <SiteFooter />
    </>
  );
}

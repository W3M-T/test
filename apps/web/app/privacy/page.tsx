import type { Metadata } from 'next';
import { PrivacyContent } from '@/components/legal/content';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';

export const metadata: Metadata = { title: 'Privacy Policy', description: 'What Poddn collects, why, who processes it, how long it is kept, and your controls.', alternates: { canonical: '/privacy' } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main><PrivacyContent /></main>
      <SiteFooter />
    </>
  );
}

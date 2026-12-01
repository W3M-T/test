import type { Metadata } from 'next';
import { TermsContent } from '@/components/legal/content';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';

export const metadata: Metadata = { title: 'Terms of Service', description: 'The rules for using Poddn, your content licence, voice-cloning ban, moderation and appeals.', alternates: { canonical: '/terms' } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main><TermsContent /></main>
      <SiteFooter />
    </>
  );
}

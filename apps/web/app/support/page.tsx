import type { Metadata } from 'next';
import { SupportContent } from '@/components/legal/content';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';

export const metadata: Metadata = { title: 'Support', description: 'Help with signing in, posting, devices and your account.', alternates: { canonical: '/support' } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main><SupportContent /></main>
      <SiteFooter />
    </>
  );
}

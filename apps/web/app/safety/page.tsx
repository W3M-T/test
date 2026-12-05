import type { Metadata } from 'next';
import { SafetyContent } from '@/components/legal/content';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';

export const metadata: Metadata = { title: 'Safety', description: 'How to report and block, crisis resources, child safety, law enforcement and copyright complaints.', alternates: { canonical: '/safety' } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main><SafetyContent /></main>
      <SiteFooter />
    </>
  );
}

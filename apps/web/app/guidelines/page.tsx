import type { Metadata } from 'next';
import { GuidelinesContent } from '@/components/legal/content';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';

export const metadata: Metadata = { title: 'Community Guidelines', description: 'What is and isn’t allowed on Poddn — named or anonymous.', alternates: { canonical: '/guidelines' } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main><GuidelinesContent /></main>
      <SiteFooter />
    </>
  );
}

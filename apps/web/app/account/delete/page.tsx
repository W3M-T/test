import type { Metadata } from 'next';
import { DeleteAccount } from '@/components/account/DeleteAccount';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';

export const metadata: Metadata = { title: 'Delete your account', description: 'Permanently delete your Poddn account and data.', alternates: { canonical: '/account/delete' } };

export default function Page() {
  return (
    <>
      <SiteHeader />
      <main className="center-wrap">
        <Aurora hue={350} />
        <DeleteAccount />
      </main>
      <SiteFooter />
    </>
  );
}

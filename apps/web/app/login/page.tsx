import { brandHue } from '@poddn/core';
import type { Metadata } from 'next';
import { LoginFlow } from '@/components/auth/LoginFlow';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';
import { safeNext } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Sign in',
  description: 'Sign in to Poddn or create an account with a 6-digit email code. No passwords.',
  alternates: { canonical: '/login' },
  robots: { index: false, follow: false },
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; error?: string; done?: string }> }) {
  const { next, error, done } = await searchParams;
  return (
    <>
      <SiteHeader hideAuth />
      <main className="center-wrap">
        <Aurora hue={brandHue} />
        <LoginFlow next={safeNext(next)} initialError={error ?? null} fromLink={done === '1'} />
      </main>
      <SiteFooter />
    </>
  );
}

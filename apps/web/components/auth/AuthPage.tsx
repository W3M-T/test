import { brandHue } from '@poddn/core';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';
import { safeNext } from '@/lib/auth';
import { AuthFlow, type AuthMode } from './AuthFlow';

export type AuthSearchParams = Promise<{ next?: string; error?: string; done?: string }>;

/** The shell shared by /login, /signup, /forgot-password and /reset-password. */
export async function AuthPage({ mode, searchParams }: { mode: AuthMode; searchParams: AuthSearchParams }) {
  const { next, error, done } = await searchParams;
  return (
    <>
      <SiteHeader hideAuth />
      <main className="center-wrap">
        <Aurora hue={brandHue} />
        <AuthFlow mode={mode} next={safeNext(next)} initialError={error ?? null} fromLink={done === '1'} />
      </main>
      <SiteFooter />
    </>
  );
}

export const AUTH_ROBOTS = { index: false, follow: false } as const;

import type { Metadata } from 'next';
import { AUTH_ROBOTS, AuthPage, type AuthSearchParams } from '@/components/auth/AuthPage';

export const metadata: Metadata = {
  title: 'Join free',
  description: 'Join Poddn free: the voice network for every kind of parent. Moms, dads, grandparents, step-parents, foster parents and guardians welcome.',
  alternates: { canonical: '/signup' },
  robots: AUTH_ROBOTS,
};

export default function SignupPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthPage mode="signup" searchParams={searchParams} />;
}

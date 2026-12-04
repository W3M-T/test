import type { Metadata } from 'next';
import { AUTH_ROBOTS, AuthPage, type AuthSearchParams } from '@/components/auth/AuthPage';

export const metadata: Metadata = {
  title: 'Sign up',
  description: 'Create your Poddn account and claim your @name.',
  alternates: { canonical: '/signup' },
  robots: AUTH_ROBOTS,
};

export default function SignupPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthPage mode="signup" searchParams={searchParams} />;
}

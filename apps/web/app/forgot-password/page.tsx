import type { Metadata } from 'next';
import { AUTH_ROBOTS, AuthPage, type AuthSearchParams } from '@/components/auth/AuthPage';

export const metadata: Metadata = {
  title: 'Reset your password',
  description: 'Get a code to set a new Poddn password.',
  alternates: { canonical: '/forgot-password' },
  robots: AUTH_ROBOTS,
};

export default function ForgotPasswordPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthPage mode="forgot" searchParams={searchParams} />;
}

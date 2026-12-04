import type { Metadata } from 'next';
import { AUTH_ROBOTS, AuthPage, type AuthSearchParams } from '@/components/auth/AuthPage';

export const metadata: Metadata = {
  title: 'Choose a new password',
  alternates: { canonical: '/reset-password' },
  robots: AUTH_ROBOTS,
};

export default function ResetPasswordPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthPage mode="reset" searchParams={searchParams} />;
}

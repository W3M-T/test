import type { Metadata } from 'next';
import { AUTH_ROBOTS, AuthPage, type AuthSearchParams } from '@/components/auth/AuthPage';

export const metadata: Metadata = {
  title: 'Log in',
  description: 'Log in to Poddn with your email or username.',
  alternates: { canonical: '/login' },
  robots: AUTH_ROBOTS,
};

export default function LoginPage({ searchParams }: { searchParams: AuthSearchParams }) {
  return <AuthPage mode="login" searchParams={searchParams} />;
}

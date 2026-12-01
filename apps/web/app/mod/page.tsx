import type { Metadata } from 'next';
import { ModConsole } from '@/components/mod/ModConsole';
import { isDemoMode } from '@/lib/env';

export const metadata: Metadata = {
  title: 'Moderation',
  robots: { index: false, follow: false, nocache: true },
};
export const dynamic = 'force-dynamic';

export default function ModPage() {
  return <ModConsole demo={isDemoMode()} />;
}

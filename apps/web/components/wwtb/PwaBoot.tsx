'use client';
/**
 * On every WWTB page: registers the service worker (push notifications, installability) and keeps
 * the browser's install prompt for the "Add to home screen" button in Settings.
 */
import { useEffect } from 'react';
import { registerWorker, watchInstallPrompt } from '@/lib/wwtb/pwa';

export function PwaBoot({ base }: { base: string }) {
  useEffect(() => {
    watchInstallPrompt();
    void registerWorker(base);
  }, [base]);
  return null;
}

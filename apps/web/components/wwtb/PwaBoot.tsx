'use client';
/**
 * On every WWTB page: registers the service worker (push notifications, installability) and keeps
 * the browser's install prompt for the "Add to home screen" button in Settings.
 */
import { useEffect } from 'react';
import { isEmbedded } from '@/lib/wwtb/embedded';
import { registerWorker, watchInstallPrompt } from '@/lib/wwtb/pwa';

export function PwaBoot({ base }: { base: string }) {
  useEffect(() => {
    // Inside the Poddn app: no service worker or install prompt (the app does notifications).
    if (isEmbedded()) return;
    watchInstallPrompt();
    void registerWorker(base);
  }, [base]);
  return null;
}

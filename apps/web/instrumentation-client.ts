/**
 * Browser error capture (runs before hydration). Uncaught errors and unhandled rejections are
 * forwarded to Sentry when NEXT_PUBLIC_SENTRY_DSN is set; otherwise nothing is sent.
 */
import { initBotId } from 'botid/client/core';
import { reportError } from '@/lib/observability';

// Invisible bot check (Vercel BotID) on the forms that email someone: bots were filling them in
// with strangers' addresses. The server half is checkBotId() in lib/auth-server/supabase.ts.
initBotId({
  protect: [
    { path: '/api/auth/signup', method: 'POST' },
    { path: '/api/auth/forgot', method: 'POST' },
  ],
});

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn && typeof window !== 'undefined') {
  window.addEventListener('error', (e) => {
    void reportError(e.error ?? e.message, { surface: 'browser', path: location.pathname }, dsn);
  });
  window.addEventListener('unhandledrejection', (e) => {
    void reportError(e.reason, { surface: 'browser', path: location.pathname }, dsn);
  });
}

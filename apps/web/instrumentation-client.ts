/**
 * Browser error capture (runs before hydration). Uncaught errors and unhandled rejections are
 * forwarded to Sentry when NEXT_PUBLIC_SENTRY_DSN is set; otherwise nothing is sent.
 */
import { reportError } from '@/lib/observability';

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
if (dsn && typeof window !== 'undefined') {
  window.addEventListener('error', (e) => {
    void reportError(e.error ?? e.message, { surface: 'browser', path: location.pathname }, dsn);
  });
  window.addEventListener('unhandledrejection', (e) => {
    void reportError(e.reason, { surface: 'browser', path: location.pathname }, dsn);
  });
}

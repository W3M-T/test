/**
 * Crash + error reporting via Sentry, enabled when EXPO_PUBLIC_SENTRY_DSN is set.
 * No DSN → everything here is a no-op, so dev and demo builds never phone home.
 */
import * as Sentry from '@sentry/react-native';

const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;
let enabled = false;

export function initMonitoring() {
  if (!dsn || enabled) return;
  Sentry.init({
    dsn,
    environment: process.env.EXPO_PUBLIC_APP_ENV ?? 'development',
    tracesSampleRate: 0.1,
    // Voice content is personal: never attach request bodies or screenshots.
    sendDefaultPii: false,
    attachScreenshot: false,
  });
  enabled = true;
}

export function captureError(error: unknown, context?: Record<string, unknown>) {
  if (!enabled) {
    if (__DEV__) console.warn('[poddn]', error, context ?? '');
    return;
  }
  Sentry.captureException(error, context ? { extra: context } : undefined);
}

export function identify(userId: string | null) {
  if (enabled) Sentry.setUser(userId ? { id: userId } : null);
}

export function wrapRoot<T>(component: T): T {
  return dsn ? (Sentry.wrap(component as never) as T) : component;
}

/** Web / no-DSN build: monitoring is a no-op (see monitoring.native.ts). */
export function initMonitoring() {}
export function captureError(error: unknown, context?: Record<string, unknown>) {
  if (process.env.NODE_ENV !== 'production') console.warn('[poddn]', error, context ?? '');
}
export function identify(_userId: string | null) {}
export function wrapRoot<T>(component: T): T {
  return component;
}

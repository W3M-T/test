/**
 * Optional error reporting. With SENTRY_DSN set, job failures, poll errors and crashes go to
 * Sentry; without it this is a no-op (the SDK isn't even loaded).
 */
import { errorMessage, type Logger, silentLogger } from './log';

export interface ErrorReporter {
  capture(err: unknown, context?: Record<string, unknown>): void;
  flush(): Promise<void>;
}

export const noopReporter: ErrorReporter = { capture() {}, async flush() {} };

export async function initErrorReporter(dsn: string | null, opts: { release?: string; log?: Logger } = {}): Promise<ErrorReporter> {
  const log = opts.log ?? silentLogger;
  if (!dsn) return noopReporter;
  try {
    const Sentry = await import('@sentry/node');
    Sentry.init({
      dsn,
      release: opts.release,
      environment: process.env.RAILWAY_ENVIRONMENT_NAME ?? process.env.NODE_ENV ?? 'production',
      tracesSampleRate: 0,
    });
    log.info('sentry enabled');
    return {
      capture(err, context) {
        Sentry.captureException(err instanceof Error ? err : new Error(errorMessage(err)), { extra: context });
      },
      async flush() {
        await Sentry.flush(2000);
      },
    };
  } catch (err) {
    log.warn('could not start sentry', { error: errorMessage(err) });
    return noopReporter;
  }
}

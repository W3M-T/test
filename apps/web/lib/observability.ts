/**
 * Error reporting without an SDK: every server error is logged as one structured JSON line
 * (Vercel log drains pick these up), and — when SENTRY_DSN is set — also sent to Sentry's
 * envelope endpoint. No-op beyond the log line when the DSN is unset.
 */
export interface ParsedDsn {
  envelopeUrl: string;
  publicKey: string;
}

export function parseDsn(dsn: string | undefined | null): ParsedDsn | null {
  if (!dsn) return null;
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/^\/+/, '').split('/').pop();
    if (!u.username || !projectId) return null;
    const prefix = u.pathname.replace(/\/[^/]*$/, '');
    return { envelopeUrl: `${u.protocol}//${u.host}${prefix}/api/${projectId}/envelope/`, publicKey: u.username };
  } catch {
    return null;
  }
}

export interface ErrorContext {
  surface: 'server' | 'browser';
  path?: string;
  method?: string;
  routePath?: string;
  routeType?: string;
  digest?: string;
}

function toError(err: unknown): { name: string; message: string; stack?: string } {
  if (err instanceof Error) return { name: err.name, message: err.message, stack: err.stack };
  return { name: 'NonError', message: typeof err === 'string' ? err : JSON.stringify(err) };
}

/** Build a minimal Sentry envelope (event item) — exported for tests. */
export function sentryEnvelope(err: unknown, ctx: ErrorContext, now = new Date()): string {
  const e = toError(err);
  const eventId = crypto.randomUUID().replace(/-/g, '');
  const event = {
    event_id: eventId,
    timestamp: now.getTime() / 1000,
    platform: 'javascript',
    level: 'error',
    environment: process.env.VERCEL_ENV ?? process.env.NODE_ENV ?? 'development',
    release: process.env.VERCEL_GIT_COMMIT_SHA,
    tags: { surface: ctx.surface, route: ctx.routePath ?? ctx.path ?? 'unknown', route_type: ctx.routeType ?? 'unknown' },
    request: ctx.path ? { url: ctx.path, method: ctx.method } : undefined,
    exception: { values: [{ type: e.name, value: e.message, stacktrace: e.stack ? { frames: [] } : undefined }] },
    extra: { stack: e.stack, digest: ctx.digest },
  };
  return [
    JSON.stringify({ event_id: eventId, sent_at: now.toISOString() }),
    JSON.stringify({ type: 'event' }),
    JSON.stringify(event),
  ].join('\n');
}

export async function reportError(err: unknown, ctx: ErrorContext, dsn = process.env.SENTRY_DSN ?? process.env.NEXT_PUBLIC_SENTRY_DSN): Promise<void> {
  const e = toError(err);
  console.error(JSON.stringify({ level: 'error', at: new Date().toISOString(), ...ctx, error: e.name, message: e.message, stack: e.stack }));
  const parsed = parseDsn(dsn);
  if (!parsed) return;
  try {
    await fetch(parsed.envelopeUrl, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-sentry-envelope',
        'x-sentry-auth': `Sentry sentry_version=7, sentry_client=poddn-web/0.1, sentry_key=${parsed.publicKey}`,
      },
      body: sentryEnvelope(err, ctx),
      signal: AbortSignal.timeout(2500),
    });
  } catch {
    // Reporting must never throw.
  }
}

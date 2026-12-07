import type { ApiError } from '@poddn/core';
import { StoreError, StoreUnavailableError } from '../store';

export const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Listener-Key',
  'Access-Control-Max-Age': '86400',
};

/** Thrown by handlers for missing resources; becomes a 404. */
export class NotFoundError extends Error {}

export function json(data: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS_HEADERS, ...extra },
  });
}

const STATUS: Record<ApiError['code'], number> = {
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  bad_request: 400,
  rate_limited: 429,
  server_error: 500,
};

export function apiError(code: ApiError['code'], error: string): Response {
  const body: ApiError = { error, code };
  return json(body, STATUS[code]);
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function readJson<T>(req: Request): Promise<Partial<T>> {
  try {
    const text = await req.text();
    if (!text) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<T>) : {};
  } catch {
    return {};
  }
}

/**
 * A refused database call → an API error, by its SQLSTATE / PostgREST code. Messages our own SQL
 * raises (rate limits, suspensions, "Not found.") are written for people and passed through;
 * constraint and PostgREST messages name tables, so those get a plain sentence instead.
 * Null = not a client error (becomes a 500).
 */
export function storeErrorResponse(err: StoreError): Response | null {
  const technical = /permission denied|row-level security|violates|constraint|relation "|column "|function /i.test(err.message);
  const msg = (fallback: string) => (err.message && !technical ? err.message : fallback);
  switch (err.code) {
    case '53400': // rate_limit() / daily limits in the database
      return apiError('rate_limited', msg('You’re doing that too fast. Try again in a little while.'));
    case '42501': // guard_action (suspended, not onboarded), blocked, not yours
      return apiError('forbidden', msg('You can’t do that.'));
    case '28000':
      return apiError('unauthorized', msg('Sign in first.'));
    case '23503': // foreign key: the pod / profile is gone
      return apiError('not_found', 'Not found.');
    case 'P0002':
    case 'PGRST116': // .single() with no row
      return apiError('not_found', msg('Not found.'));
    case '22023': // invalid_parameter_value (our own checks, e.g. self-follow)
      return apiError('bad_request', msg('That request isn’t valid.'));
    case '22P02': // invalid text representation (e.g. a malformed uuid)
    case '23514': // check constraint
      return apiError('bad_request', 'That request isn’t valid.');
    default:
      return null;
  }
}

/** Wrap a handler so thrown errors become clean JSON API errors. */
export async function guard(fn: () => Promise<Response>): Promise<Response> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof StoreUnavailableError) return apiError('unauthorized', err.message);
    if (err instanceof NotFoundError) return apiError('not_found', err.message || 'Not found.');
    if (err instanceof StoreError) {
      const res = storeErrorResponse(err);
      if (res) return res;
    }
    const message = err instanceof Error ? err.message : 'Unexpected error';
    if (/rate|too many|slow down/i.test(message)) return apiError('rate_limited', message);
    console.error('[device-api]', err);
    return apiError('server_error', 'Something went wrong.');
  }
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Shared plumbing for the /api/auth/* route handlers. */
import { NextResponse } from 'next/server';
import { authServerDeps, clientIp } from './supabase';
import type { AuthServerDeps, FlowResult } from './flows';

const NO_STORE = { 'Cache-Control': 'no-store' };

export function json(r: FlowResult): NextResponse {
  return NextResponse.json(r.body, { status: r.status, headers: NO_STORE });
}

/** JSON-only (a cross-site form can't send application/json without a CORS preflight). */
export async function authPost(
  req: Request,
  flow: (input: Record<string, unknown>, ip: string | null, d: AuthServerDeps) => Promise<FlowResult>,
  deps: AuthServerDeps | null = authServerDeps(),
): Promise<NextResponse> {
  if (!(req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')) {
    return json({ status: 415, body: { ok: false, error: 'Send JSON.' } });
  }
  if (!deps) return json({ status: 503, body: { ok: false, code: 'not_configured', error: 'Accounts aren’t set up on this deployment yet. Try again soon.' } });
  const input = (await req.json().catch(() => null)) as unknown;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return json({ status: 400, body: { ok: false, error: 'Bad request.' } });
  try {
    return json(await flow(input as Record<string, unknown>, clientIp(req), deps));
  } catch (e) {
    console.error(`[auth] ${(e as Error).message}`);
    return json({ status: 500, body: { ok: false, error: 'Something went wrong. Try again.' } });
  }
}

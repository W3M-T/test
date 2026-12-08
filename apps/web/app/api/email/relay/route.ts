import { handlePoddnRelay, poddnRelayDepsFromEnv } from '@/lib/email/relay';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Poddn email digests from the worker, sent with the site's Resend key. See lib/email/relay. */
export function POST(req: Request) {
  return handlePoddnRelay(req, poddnRelayDepsFromEnv());
}

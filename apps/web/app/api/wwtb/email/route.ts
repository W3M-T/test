import { handleRelay, relayDepsFromEnv } from '@/lib/wwtb/email-relay';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** WWTB emails from the worker, sent with the site's Resend key. See lib/wwtb/email-relay. */
export function POST(req: Request) {
  return handleRelay(req, relayDepsFromEnv());
}

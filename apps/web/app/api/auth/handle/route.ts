import { handleAvailability } from '@/lib/auth-server/flows';
import { json } from '@/lib/auth-server/route';
import { authServerDeps } from '@/lib/auth-server/supabase';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(req: Request) {
  const deps = authServerDeps();
  if (!deps) return json({ status: 503, body: { ok: false, code: 'not_configured', error: 'Accounts aren’t set up on this deployment yet.' } });
  return json(await handleAvailability(new URL(req.url).searchParams.get('h'), deps));
}

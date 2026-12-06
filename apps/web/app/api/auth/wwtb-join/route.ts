import { authPost } from '@/lib/auth-server/route';
import { wwtbJoin } from '@/lib/wwtb/join';
import { wwtbJoinDeps } from '@/lib/wwtb/join-server';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/** Joining WWTB with a team code: see lib/wwtb/join.ts. */
export function POST(req: Request) {
  const deps = wwtbJoinDeps();
  return authPost(req, (input, ip) => wwtbJoin(input, ip, deps!), deps ? undefined : null);
}

import { loginWithHandle } from '@/lib/auth-server/flows';
import { authPost } from '@/lib/auth-server/route';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function POST(req: Request) {
  return authPost(req, loginWithHandle);
}

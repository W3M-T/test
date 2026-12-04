import type { NextRequest } from 'next/server';
import { handleAuthCallback } from '@/lib/auth-callback';

export const dynamic = 'force-dynamic';

export function GET(req: NextRequest) {
  return handleAuthCallback(req);
}

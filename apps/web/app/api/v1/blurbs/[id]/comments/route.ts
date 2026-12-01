import { deviceDeps } from '@/lib/device-api/deps';
import * as h from '@/lib/device-api/handlers';
import { preflight } from '@/lib/device-api/http';

export const dynamic = 'force-dynamic';
type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  return h.getComments(req, deviceDeps(), (await params).id);
}
export async function POST(req: Request, { params }: Ctx) {
  return h.postComment(req, deviceDeps(), (await params).id);
}
export const OPTIONS = () => preflight();

import { deviceDeps } from '@/lib/device-api/deps';
import * as h from '@/lib/device-api/handlers';
import { preflight } from '@/lib/device-api/http';

export const dynamic = 'force-dynamic';

export const POST = (req: Request) => h.postCommand(req, deviceDeps());
export const OPTIONS = () => preflight();

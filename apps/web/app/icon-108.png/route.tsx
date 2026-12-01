import { appIcon } from '@/lib/og/app-icon';

export const dynamic = 'force-static';
export function GET() {
  return appIcon(108);
}

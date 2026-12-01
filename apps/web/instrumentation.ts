import type { Instrumentation } from 'next';
import { reportError } from '@/lib/observability';

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  await reportError(err, {
    surface: 'server',
    path: request.path,
    method: request.method,
    routePath: context.routePath,
    routeType: context.routeType,
    digest: typeof err === 'object' && err !== null && 'digest' in err ? String((err as { digest: unknown }).digest) : undefined,
  });
};

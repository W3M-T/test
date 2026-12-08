/**
 * Anonymous posting on the web: asks the database whether this account may post anonymously.
 * The line under the switch comes from @poddn/core, shared with the app.
 */
import type { AnonStatus } from '@poddn/core';

export { ANON_PRIVACY, anonNote, until, type AnonStatus } from '@poddn/core';

export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export async function loadAnonStatus(sb: RpcClient): Promise<AnonStatus | null> {
  const { data, error } = await sb.rpc('get_anonymous_status');
  if (error || !data || typeof data !== 'object') return null;
  return data as AnonStatus;
}

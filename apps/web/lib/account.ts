/**
 * Account lifecycle actions for /account/delete and /account/export (docs/SAFETY_API.md).
 * Pure + injectable so the "only delete after the username matches" rule is unit-tested.
 */
type RpcClient = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };

export function normalizeTyped(handle: string): string {
  return handle.trim().replace(/^@+/, '').toLowerCase();
}

export function handlesMatch(typed: string, handle: string | null | undefined): boolean {
  if (!handle) return false;
  const t = normalizeTyped(typed);
  return t.length > 0 && t === normalizeTyped(handle);
}

export async function requestAccountDeletion(sb: RpcClient, typed: string, handle: string | null | undefined): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!handlesMatch(typed, handle)) return { ok: false, error: 'Type your username exactly as shown to confirm.' };
  const { error } = await sb.rpc('delete_my_account');
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}

export function exportFilename(handle: string | null | undefined, now: Date = new Date()): string {
  const safe = normalizeTyped(handle ?? 'account').replace(/[^a-z0-9_.-]/g, '') || 'account';
  return `poddn-${safe}-${now.toISOString().slice(0, 10)}.json`;
}

export async function fetchExport(sb: RpcClient): Promise<unknown> {
  const { data, error } = await sb.rpc('export_my_data');
  if (error) throw new Error(error.message);
  return data;
}

export async function fetchOwnHandle(sb: RpcClient, userId: string): Promise<string | null> {
  const { data } = await sb.rpc('get_profile', { p_handle: userId });
  return (data as { handle?: string } | null)?.handle ?? null;
}

/** Did this account ever sign in with Apple? (Supabase lists linked providers on the user.) */
export function usesAppleSignIn(user: { app_metadata?: { providers?: unknown }; identities?: { provider: string }[] | null }): boolean {
  const providers = Array.isArray(user.app_metadata?.providers) ? (user.app_metadata.providers as unknown[]) : [];
  return providers.includes('apple') || (user.identities ?? []).some((i) => i.provider === 'apple');
}

/** Apple's guidance (TN3194) for ending Sign in with Apple for an app after the account is deleted. */
export const APPLE_STOP_USING =
  'You signed in with Apple. After deleting, also remove Poddn from your Apple ID: on your iPhone, open Settings → your name → Sign-In & Security → Sign in with Apple → Poddn → Stop Using Apple ID.';

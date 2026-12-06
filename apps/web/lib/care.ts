/**
 * The kids' privacy and getting-help window on your own profile opens by itself once per
 * account. "Seen" is stored in your settings (update_my_settings), so it follows you across devices.
 */
export interface CareSettingsClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
}

/** Open it now (and remember that it was shown) if this account hasn't seen it yet. */
export async function claimFirstCareNotice(sb: CareSettingsClient): Promise<boolean> {
  const { data, error } = await sb.rpc('get_my_settings');
  if (error || !data || typeof data !== 'object') return false;
  if ((data as { care_notice_seen?: unknown }).care_notice_seen === true) return false;
  // Marked as soon as it opens: a refresh or a second tab never shows it again.
  await sb.rpc('update_my_settings', { p_patch: { care_notice_seen: true } });
  return true;
}

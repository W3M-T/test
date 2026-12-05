/**
 * Anonymous posting on the web. The database decides (get_anonymous_status / create_blurb: 18+,
 * account at least 3 days old, 3 anonymous pods a day); this turns its answer into the line shown
 * under the recorder's "Post anonymously" switch. Pure, so it's unit-tested.
 */
export interface AnonStatus {
  allowed: boolean;
  code?: 'age' | 'new_account' | 'daily_limit';
  reason?: string;
  available_at?: string | null;
  remaining_today?: number;
}

export interface RpcClient {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string } | null }>;
}

export async function loadAnonStatus(sb: RpcClient): Promise<AnonStatus | null> {
  const { data, error } = await sb.rpc('get_anonymous_status');
  if (error || !data || typeof data !== 'object') return null;
  return data as AnonStatus;
}

/** 2 days → "in 2 days"; 5 h → "in 5 hours"; 40 min → "in 40 minutes". Rounds up. */
export function until(iso: string | null | undefined, now = Date.now()): string | null {
  if (!iso) return null;
  const ms = Date.parse(iso) - now;
  if (!Number.isFinite(ms)) return null;
  if (ms <= 60_000) return 'in a minute';
  const min = Math.ceil(ms / 60_000);
  if (min < 60) return `in ${min} minutes`;
  const h = Math.ceil(ms / 3_600_000);
  if (h < 24) return h === 1 ? 'in an hour' : `in ${h} hours`;
  const d = Math.ceil(ms / 86_400_000);
  return d === 1 ? 'tomorrow' : `in ${d} days`;
}

export const ANON_PRIVACY = 'People won’t see your name or photo, and it won’t show on your profile. Poddn can still tell it’s yours, to keep people safe.';

/** The line under the switch. `undefined` while checking, `null` if the check failed. */
export function anonNote(s: AnonStatus | null | undefined, now = Date.now()): string {
  if (s === undefined) return 'Checking whether you can post anonymously…';
  if (s === null) return 'We couldn’t check anonymous posting just now. Try again in a moment.';
  if (s.allowed) {
    const left = s.remaining_today ?? 3;
    return `${ANON_PRIVACY} ${left === 1 ? '1 anonymous pod' : `${left} anonymous pods`} left today.`;
  }
  const when = until(s.available_at, now);
  switch (s.code) {
    case 'new_account':
      return when ? `Anonymous posting unlocks ${when}, 3 days after you joined.` : (s.reason ?? 'Anonymous posting unlocks 3 days after you join.');
    case 'daily_limit':
      return when ? `You’ve posted 3 anonymous pods today. You can post another ${when}.` : (s.reason ?? 'You can post 3 anonymous pods a day.');
    default:
      return s.reason ?? 'Anonymous posting isn’t available on your account.';
  }
}

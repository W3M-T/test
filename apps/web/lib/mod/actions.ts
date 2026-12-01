/**
 * Moderation action rules + the exact mod_act() payload (docs/SAFETY_API.md).
 * Pure functions so the console and tests share one source of truth.
 */
import type { ModAction, ModTargetType } from '@poddn/core';

export const ACTION_LABELS: Record<ModAction, string> = {
  dismiss: 'Dismiss',
  remove: 'Remove',
  restore: 'Restore',
  approve: 'Approve & publish',
  warn: 'Warn',
  suspend: 'Suspend',
  ban: 'Ban',
  unsuspend: 'Lift suspension',
  clear_profile: 'Clear profile',
};

/** Actions that take something away from a user require a written reason (audit + user notice). */
export const PUNITIVE: readonly ModAction[] = ['remove', 'warn', 'suspend', 'ban', 'clear_profile'];
export const SUSPEND_DAYS = [1, 3, 7, 30, 90] as const;

/** Which actions make sense for each target (queue items). For blurb/comment targets, warn/suspend/ban act on the author. */
export const ACTIONS_FOR: Record<ModTargetType, readonly ModAction[]> = {
  blurb: ['dismiss', 'remove', 'restore', 'warn', 'suspend', 'ban'],
  comment: ['dismiss', 'remove', 'restore', 'warn', 'suspend', 'ban'],
  profile: ['dismiss', 'clear_profile', 'warn', 'suspend', 'ban', 'unsuspend'],
};
/** Held-for-review blurbs. */
export const HELD_ACTIONS: readonly ModAction[] = ['approve', 'remove', 'warn', 'suspend', 'ban'];
/** User drawer (target_type 'profile'). */
export const USER_ACTIONS: readonly ModAction[] = ['warn', 'suspend', 'unsuspend', 'ban', 'clear_profile'];

export interface ModActInput {
  action: ModAction;
  targetType: ModTargetType;
  targetId: string;
  reason?: string | null;
  days?: number | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function validateModAction(input: ModActInput): string | null {
  if (!UUID.test(input.targetId)) return 'Invalid target id.';
  if (PUNITIVE.includes(input.action) && (input.reason ?? '').trim().length < 3) {
    return `Add a reason before you ${ACTION_LABELS[input.action].toLowerCase()} — the user is told why, and it goes in the audit log.`;
  }
  if (input.action === 'suspend') {
    const d = input.days ?? 0;
    if (!Number.isInteger(d) || d < 1 || d > 365) return 'Pick a suspension length (1–365 days).';
  }
  return null;
}

/** Arguments for `rpc('mod_act', …)`. Throws on invalid input so nothing half-valid reaches the DB. */
export function modActArgs(input: ModActInput) {
  const problem = validateModAction(input);
  if (problem) throw new Error(problem);
  return {
    p_action: input.action,
    p_target_type: input.targetType,
    p_target_id: input.targetId,
    p_reason: input.reason?.trim() || null,
    p_days: input.action === 'suspend' ? input.days ?? null : null,
  };
}

/** "3h 12m left" / "Overdue by 2h" against the moderation SLA. */
export function slaLabel(firstReportedAt: string, slaHours: number, now: Date = new Date()): { text: string; overdue: boolean; ratio: number } {
  const elapsed = now.getTime() - new Date(firstReportedAt).getTime();
  const total = slaHours * 3_600_000;
  const left = total - elapsed;
  const fmt = (ms: number) => {
    const m = Math.round(Math.abs(ms) / 60_000);
    if (m < 60) return `${m}m`;
    const h = Math.floor(m / 60);
    return h < 48 ? `${h}h ${m % 60}m` : `${Math.round(h / 24)}d`;
  };
  return left >= 0
    ? { text: `${fmt(left)} left`, overdue: false, ratio: Math.min(1, elapsed / total) }
    : { text: `Overdue ${fmt(left)}`, overdue: true, ratio: 1 };
}

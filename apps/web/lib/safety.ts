/**
 * Report and block on the web (docs/SAFETY_API.md). Pure + injectable so the rules are unit-tested;
 * components pass the browser Supabase client. The database does the real checks (sign-in, rate
 * limits, "you can't block yourself", anonymous blocks that never reveal who posted).
 */
import { MODERATION_SLA_HOURS, REPORT_REASONS, type ReportReason, type ReportTarget } from '@poddn/core';

type RpcError = { message: string; code?: string } | null;
export type RpcClient = { rpc: (fn: string, args?: Record<string, unknown>) => PromiseLike<{ data: unknown; error: RpcError }> };

export type SafetyResult = { ok: true; message: string } | { ok: false; signin: boolean; message: string };

export const REPORT_DETAILS_MAX = 500;
const SIGNIN_CODE = '28000';

export function isReportReason(v: unknown): v is ReportReason {
  return typeof v === 'string' && REPORT_REASONS.some((r) => r.id === v);
}

export function reportThanks(duplicate: boolean): string {
  return duplicate ? 'You already reported this. We’re on it.' : `Thanks. We review reports within ${MODERATION_SLA_HOURS} hours.`;
}

function failure(error: { message: string; code?: string }): SafetyResult {
  const signin = error.code === SIGNIN_CODE;
  return { ok: false, signin, message: signin ? 'Log in first.' : error.message || 'That didn’t work. Try again.' };
}

export async function submitReport(
  sb: RpcClient,
  target: ReportTarget,
  id: string,
  reason: unknown,
  details?: string | null,
): Promise<SafetyResult> {
  if (!isReportReason(reason)) return { ok: false, signin: false, message: 'Choose a reason for the report.' };
  const text = (details ?? '').trim().slice(0, REPORT_DETAILS_MAX);
  const { data, error } = await sb.rpc('report_content', {
    p_target_type: target,
    p_target_id: id,
    p_reason: reason,
    p_details: text || null,
  });
  if (error) return failure(error);
  return { ok: true, message: reportThanks(!!(data as { duplicate?: boolean } | null)?.duplicate) };
}

/** What gets blocked: a named account, or the unknown author of one anonymous pod. */
export type BlockTarget =
  | { kind: 'profile'; profileId: string; handle: string }
  | { kind: 'anonymous'; blurbId: string };

export function blockedMessage(t: BlockTarget): string {
  return t.kind === 'profile'
    ? `You blocked @${t.handle}. You won’t see each other’s pods, and you no longer follow each other.`
    : 'Blocked. You won’t hear this person’s anonymous pods again.';
}

/** Shown before blocking, so people know what happens (and that it can be undone). */
export function blockExplainer(t: BlockTarget): string {
  return t.kind === 'profile'
    ? `You won’t see each other’s pods or comments, and neither of you can follow the other. @${t.handle} isn’t told. You can unblock anytime from Blocked accounts.`
    : 'You won’t hear this person’s anonymous pods again. We don’t tell you who it was, and we don’t tell them. You can unblock anytime from Blocked accounts.';
}

export async function block(sb: RpcClient, t: BlockTarget): Promise<SafetyResult> {
  const { error } = t.kind === 'profile'
    ? await sb.rpc('block_user', { p_profile_id: t.profileId })
    : await sb.rpc('block_anonymous_author', { p_blurb_id: t.blurbId });
  if (error) return failure(error);
  return { ok: true, message: blockedMessage(t) };
}

export async function unblock(sb: RpcClient, kind: 'profile' | 'anonymous', id: string): Promise<SafetyResult> {
  const { error } = await sb.rpc('unblock', { p_kind: kind, p_id: id });
  if (error) return failure(error);
  return { ok: true, message: 'Unblocked.' };
}

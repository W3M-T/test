import { MODERATION_SLA_HOURS, REPORT_REASONS } from '@poddn/core';
import { describe, expect, it, vi } from 'vitest';
import { block, blockedMessage, blockExplainer, isReportReason, reportThanks, submitReport, unblock, type RpcClient } from '@/lib/safety';

function fake(result: { data?: unknown; error?: { message: string; code?: string } | null } = {}) {
  const rpc = vi.fn(async (_fn: string, _args?: Record<string, unknown>) => ({ data: result.data ?? null, error: result.error ?? null }));
  return { sb: { rpc } as RpcClient, rpc };
}

describe('report', () => {
  it('only accepts the shared reason list', () => {
    for (const r of REPORT_REASONS) expect(isReportReason(r.id)).toBe(true);
    expect(isReportReason('rude')).toBe(false);
    expect(isReportReason(null)).toBe(false);
  });

  it('refuses without a reason and never calls the database', async () => {
    const { sb, rpc } = fake();
    expect(await submitReport(sb, 'blurb', 'b1', null)).toMatchObject({ ok: false, message: 'Choose a reason for the report.' });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('sends trimmed, capped details and thanks the reporter', async () => {
    const { sb, rpc } = fake({ data: { ok: true, duplicate: false } });
    const res = await submitReport(sb, 'profile', 'p1', 'harassment', `  ${'x'.repeat(600)}  `);
    expect(res).toEqual({ ok: true, message: `Thanks. We review reports within ${MODERATION_SLA_HOURS} hours.` });
    expect(rpc).toHaveBeenCalledWith('report_content', { p_target_type: 'profile', p_target_id: 'p1', p_reason: 'harassment', p_details: 'x'.repeat(500) });
  });

  it('sends null for empty details and says so on a duplicate', async () => {
    const { sb, rpc } = fake({ data: { ok: true, duplicate: true } });
    expect(await submitReport(sb, 'blurb', 'b1', 'spam', '   ')).toEqual({ ok: true, message: reportThanks(true) });
    expect(rpc.mock.calls[0]![1]).toMatchObject({ p_details: null });
  });

  it('asks to log in when the database says so, and passes other errors through', async () => {
    expect(await submitReport(fake({ error: { message: 'Sign in to report.', code: '28000' } }).sb, 'blurb', 'b1', 'spam'))
      .toEqual({ ok: false, signin: true, message: 'Log in first.' });
    expect(await submitReport(fake({ error: { message: 'You’re doing that too fast. Try again in a little while.', code: '53400' } }).sb, 'blurb', 'b1', 'spam'))
      .toEqual({ ok: false, signin: false, message: 'You’re doing that too fast. Try again in a little while.' });
  });
});

describe('block', () => {
  it('blocks a named account by profile id', async () => {
    const { sb, rpc } = fake();
    const t = { kind: 'profile', profileId: 'p1', handle: 'maya' } as const;
    expect(await block(sb, t)).toEqual({ ok: true, message: blockedMessage(t) });
    expect(rpc).toHaveBeenCalledWith('block_user', { p_profile_id: 'p1' });
  });

  it('blocks an anonymous poster by pod id, without ever naming them', async () => {
    const { sb, rpc } = fake();
    const t = { kind: 'anonymous', blurbId: 'b9' } as const;
    await block(sb, t);
    expect(rpc).toHaveBeenCalledWith('block_anonymous_author', { p_blurb_id: 'b9' });
    expect(blockedMessage(t)).not.toMatch(/@/);
    expect(blockExplainer(t)).toMatch(/don’t tell you who it was/);
  });

  it('explains what blocking does before it happens', () => {
    const text = blockExplainer({ kind: 'profile', profileId: 'p1', handle: 'maya' });
    expect(text).toContain('@maya isn’t told');
    expect(text).toMatch(/unblock anytime/i);
  });

  it('shows the database error (e.g. blocking yourself)', async () => {
    const { sb } = fake({ error: { message: 'You can’t block yourself.', code: '22023' } });
    expect(await block(sb, { kind: 'profile', profileId: 'me', handle: 'me' })).toMatchObject({ ok: false, message: 'You can’t block yourself.' });
  });

  it('unblocks by kind and id', async () => {
    const { sb, rpc } = fake();
    expect(await unblock(sb, 'anonymous', 'ab1')).toEqual({ ok: true, message: 'Unblocked.' });
    expect(rpc).toHaveBeenCalledWith('unblock', { p_kind: 'anonymous', p_id: 'ab1' });
  });
});

describe('report UI has no crisis numbers', () => {
  it('keeps 988 and hotline text out of the web report and block flow', async () => {
    const fs = await import('node:fs');
    const src = fs.readFileSync(new URL('../components/safety/Safety.tsx', import.meta.url), 'utf8') + fs.readFileSync(new URL('../lib/safety.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/988|hotline|crisis/i);
  });
});

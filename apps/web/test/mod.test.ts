import { describe, expect, it, vi } from 'vitest';
import { modActArgs, slaLabel, validateModAction } from '@/lib/mod/actions';
import { handleModAudio, type ModAudioDeps } from '@/lib/mod/audio';
import { createModApi, demoModApi } from '@/lib/mod/client';

const BLURB = '00000000-0000-4000-9000-000000000008';
const req = (q: string, token?: string) =>
  new Request(`https://poddn.test/api/mod/audio?${q}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

function deps(over: Partial<ModAudioDeps> = {}) {
  return {
    isModerator: vi.fn(async (t: string) => (t === 'mod-token' ? true : t === 'user-token' ? false : null)),
    signUrl: vi.fn(async (bucket: string, path: string) => (bucket === 'quarantine' ? `https://cdn.test/${bucket}/${path}?sig=1` : null)),
    ...over,
  } satisfies ModAudioDeps;
}

describe('/api/mod/audio authorization', () => {
  it('requires a bearer token', async () => {
    const d = deps();
    const res = await handleModAudio(req(`blurb_id=${BLURB}`), d);
    expect(res.status).toBe(401);
    expect(d.isModerator).not.toHaveBeenCalled();
    expect(d.signUrl).not.toHaveBeenCalled();
  });
  it('validates the blurb id before touching storage', async () => {
    const d = deps();
    expect((await handleModAudio(req('blurb_id=../../etc', 'mod-token'), d)).status).toBe(400);
    expect(d.signUrl).not.toHaveBeenCalled();
  });
  it('rejects expired/invalid tokens and non-moderators', async () => {
    const d = deps();
    expect((await handleModAudio(req(`blurb_id=${BLURB}`, 'garbage'), d)).status).toBe(401);
    const res = await handleModAudio(req(`blurb_id=${BLURB}`, 'user-token'), d);
    expect(res.status).toBe(403);
    expect(d.isModerator).toHaveBeenCalledWith('user-token');
    expect(d.signUrl).not.toHaveBeenCalled();
  });
  it('signs quarantine audio for moderators, short-lived', async () => {
    const d = deps();
    const res = await handleModAudio(req(`blurb_id=${BLURB}`, 'mod-token'), d);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { url: string; bucket: string; expires_in: number };
    expect(body.bucket).toBe('quarantine');
    expect(body.expires_in).toBeLessThanOrEqual(300);
    expect(d.signUrl).toHaveBeenCalledWith('quarantine', `blurbs/${BLURB}.m4a`, 300);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
  it('falls back to the public bucket, then 404', async () => {
    const audioOnly = deps({ signUrl: vi.fn(async (b: string) => (b === 'audio' ? 'https://cdn.test/audio' : null)) });
    expect(((await (await handleModAudio(req(`blurb_id=${BLURB}`, 'mod-token'), audioOnly)).json()) as { bucket: string }).bucket).toBe('audio');
    const none = deps({ signUrl: vi.fn(async () => null) });
    expect((await handleModAudio(req(`blurb_id=${BLURB}`, 'mod-token'), none)).status).toBe(404);
  });
  it('explains a missing service role', async () => {
    expect((await handleModAudio(req(`blurb_id=${BLURB}`, 'mod-token'), null)).status).toBe(503);
  });
});

describe('mod_act payloads', () => {
  const base = { targetType: 'blurb' as const, targetId: BLURB };
  it('dismiss needs no reason', () => {
    expect(modActArgs({ ...base, action: 'dismiss' })).toEqual({ p_action: 'dismiss', p_target_type: 'blurb', p_target_id: BLURB, p_reason: null, p_days: null });
  });
  it('punitive actions require a reason', () => {
    for (const action of ['remove', 'warn', 'suspend', 'ban', 'clear_profile'] as const) {
      expect(validateModAction({ ...base, action, days: 7 })).toMatch(/reason/i);
      expect(() => modActArgs({ ...base, action, days: 7, reason: ' ' })).toThrow();
    }
  });
  it('suspend sends days; others never do', () => {
    expect(validateModAction({ ...base, action: 'suspend', reason: 'Repeated harassment' })).toMatch(/length/);
    expect(modActArgs({ ...base, action: 'suspend', reason: ' Repeated harassment ', days: 7 })).toMatchObject({ p_action: 'suspend', p_reason: 'Repeated harassment', p_days: 7 });
    expect(modActArgs({ ...base, action: 'ban', reason: 'CSAM', days: 7 }).p_days).toBeNull();
  });
  it('rejects non-uuid targets', () => {
    expect(() => modActArgs({ action: 'dismiss', targetType: 'comment', targetId: '1; drop table' })).toThrow(/target/);
  });
});

describe('mod API client', () => {
  it('calls the documented RPCs with exact arguments', async () => {
    const rpc = vi.fn(async (fn: string) => ({ data: fn === 'am_i_moderator' ? true : fn === 'mod_act' ? { ok: true } : [], error: null }));
    const api = createModApi({ rpc, auth: { getSession: async () => ({ data: { session: { access_token: 'tok' } } }) } } as never);
    expect(await api.amIModerator()).toBe(true);
    await api.queue(25);
    expect(rpc).toHaveBeenCalledWith('mod_queue', { p_limit: 25 });
    await api.act({ action: 'remove', targetType: 'comment', targetId: BLURB, reason: 'threat' });
    expect(rpc).toHaveBeenCalledWith('mod_act', { p_action: 'remove', p_target_type: 'comment', p_target_id: BLURB, p_reason: 'threat', p_days: null });
  });
  it('sends the session token to the audio route', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ url: 'https://signed' }), { status: 200 }));
    const api = createModApi({ rpc: vi.fn(), auth: { getSession: async () => ({ data: { session: { access_token: 'tok-123' } } }) } } as never, fetchImpl as never);
    expect(await api.audioUrl(BLURB)).toBe('https://signed');
    expect(fetchImpl).toHaveBeenCalledWith(`/api/mod/audio?blurb_id=${BLURB}`, { headers: { Authorization: 'Bearer tok-123' } });
  });
  it('demo fixtures: urgent item present, actions clear the queue and log', async () => {
    const api = demoModApi();
    const q = await api.queue();
    expect(q.some((i) => i.urgent)).toBe(true);
    expect(q.some((i) => i.target.is_anonymous === true && i.author?.handle === 'priya.k')).toBe(true);
    const first = q[0]!;
    await api.act({ action: 'dismiss', targetType: first.target_type, targetId: first.target_id });
    expect((await api.queue()).length).toBe(q.length - 1);
    expect((await api.log())[0]!.action).toBe('dismiss');
    expect(await api.audioUrl('00000000-0000-4000-9000-000000000002')).toBe('/demo/02.m4a');
  });
});

describe('SLA labels', () => {
  const now = new Date('2026-12-02T12:00:00Z');
  it('counts down and goes overdue', () => {
    expect(slaLabel('2026-12-02T09:00:00Z', 24, now)).toMatchObject({ text: '21h 0m left', overdue: false });
    expect(slaLabel('2026-12-01T10:00:00Z', 24, now)).toMatchObject({ text: 'Overdue 2h 0m', overdue: true });
  });
});

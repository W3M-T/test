import { describe, expect, it } from 'vitest';
import * as h from '@/lib/device-api/handlers';
import { sha256Hex } from '@/lib/device-api/auth';
import { demoStore } from '@/lib/store';
import { fakeStore, SITE, USER_ID } from './helpers';

const MAYA = '00000000-0000-4000-9000-000000000002';
const demo = () => ({ store: demoStore(), siteUrl: SITE });
const req = (path: string, init: RequestInit = {}) => new Request(`${SITE}${path}`, init);
const post = (path: string, body: unknown, token?: string) =>
  req(path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });

describe('Device API (demo mode)', () => {
  it('serves the feed as DeviceBlurbs with glance cards, narrator line and absolute audio', async () => {
    const res = await h.getFeed(req('/api/v1/feed?limit=5'), demo());
    expect(res.status).toBe(200);
    expect(res.headers.get('access-control-allow-origin')).toBe('*');
    const body = await res.json();
    expect(body.mode).toBe('for_you');
    expect(body.items).toHaveLength(5);
    const b = body.items[0];
    expect(b.audio_url).toMatch(/^https:\/\/poddn\.test\/demo\//);
    expect(b.glance.line1.length).toBeLessThanOrEqual(32);
    expect(b.narrator_intro).toMatch(/seconds?\.$/);
    expect(b.share_url).toBe(`${SITE}/b/${b.id}`);
  });

  it('filters by topic and validates input', async () => {
    const res = await h.getFeed(req('/api/v1/feed?topic=storytime'), demo());
    const body = await res.json();
    expect(body.mode).toBe('topic');
    expect(body.items.every((b: { topic: string }) => b.topic === 'storytime')).toBe(true);
    expect((await h.getFeed(req('/api/v1/feed?mode=nope'), demo())).status).toBe(400);
    expect((await h.getFeed(req('/api/v1/feed?topic=nope'), demo())).status).toBe(400);
  });

  it('excludes ids the device already has', async () => {
    const all = await (await h.getFeed(req('/api/v1/feed?limit=3'), demo())).json();
    const ids = all.items.map((b: { id: string }) => b.id).join(',');
    const next = await (await h.getFeed(req(`/api/v1/feed?limit=3&exclude=${ids}`), demo())).json();
    expect(next.items.some((b: { id: string }) => ids.includes(b.id))).toBe(false);
  });

  it('returns a blurb with its voice replies, 404 for unknown ids', async () => {
    const res = await h.getBlurb(req(`/api/v1/blurbs/${MAYA}`), demo(), MAYA);
    const body = await res.json();
    expect(body.item.id).toBe(MAYA);
    expect(body.replies[0].is_duet).toBe(true);
    expect((await h.getBlurb(req('/x'), demo(), '00000000-0000-4000-9000-000000000999')).status).toBe(404);
    expect((await h.getBlurb(req('/x'), demo(), 'not-a-uuid')).status).toBe(400);
  });

  it('refuses writes and pairing with a clear 401', async () => {
    const like = await h.postLike(post(`/api/v1/blurbs/${MAYA}/like`, {}, 'tok'), demo(), MAYA);
    expect(like.status).toBe(401);
    expect((await like.json()).error).toContain('demo mode');
    expect((await h.postPairStart(post('/api/v1/devices/pair/start', { device_kind: 'glasses', device_label: 'Ray-Ban' }), demo())).status).toBe(401);
  });

  it('accepts listens without recording anything', async () => {
    const res = await h.postListen(post(`/api/v1/blurbs/${MAYA}/listen`, { listened_ms: 30000, completed: true }), demo(), MAYA);
    expect(res.status).toBe(200);
  });

  it('parses voice commands into client actions and spoken answers', async () => {
    const next = await (await h.postCommand(post('/api/v1/command', { text: 'uh, next one please' }), demo())).json();
    expect(next).toMatchObject({ client_action: 'next', ok: true });
    const who = await (await h.postCommand(post('/api/v1/command', { text: "who's talking", blurb_id: MAYA }), demo())).json();
    expect(who.speech).toBe('This is Maya Okafor, talking about technology.');
    const like = await (await h.postCommand(post('/api/v1/command', { text: 'like that', blurb_id: MAYA }), demo())).json();
    expect(like).toMatchObject({ ok: false, client_action: null });
    const junk = await (await h.postCommand(post('/api/v1/command', { text: 'order a pizza' }), demo())).json();
    expect(junk).toMatchObject({ command: null, ok: false });
  });
});

describe('Device API (live backend)', () => {
  it('pairs a device: start returns a code + secret, poll returns a token once linked', async () => {
    const store = fakeStore();
    const deps = { store, siteUrl: SITE, secret: () => 'secret-1' };
    const start = await h.postPairStart(post('/api/v1/devices/pair/start', { device_kind: 'glasses', device_label: 'Ray-Ban Meta' }), deps);
    expect(start.status).toBe(201);
    const s = await start.json();
    expect(s).toMatchObject({ code: '482915', poll_secret: 'secret-1', link_url: `${SITE}/link?code=482915` });
    expect(s.speech).toContain('4 8 2. 9 1 5');
    expect(store.startLink).toHaveBeenCalledWith('glasses', 'Ray-Ban Meta', sha256Hex('secret-1'), null);

    const poll = await h.postPairPoll(post('/api/v1/devices/pair/poll', { link_id: s.link_id, poll_secret: 'secret-1' }), { ...deps, secret: () => 'token-1' });
    expect(await poll.json()).toMatchObject({ status: 'linked', token: 'token-1', user: { id: USER_ID } });
    expect(store.pollLink).toHaveBeenCalledWith(s.link_id, sha256Hex('secret-1'), sha256Hex('token-1'));
  });

  it('acts for the token owner', async () => {
    const store = fakeStore();
    const deps = { store, siteUrl: SITE };
    const res = await h.postLike(post(`/api/v1/blurbs/${MAYA}/like`, { on: true }, 'device-token'), deps, MAYA);
    expect(res.status).toBe(200);
    expect(store.resolveToken).toHaveBeenCalledWith(sha256Hex('device-token'));
    expect(store.setLike).toHaveBeenCalledWith(USER_ID, MAYA, true);
    const unlike = await h.postLike(req(`/api/v1/blurbs/${MAYA}/like`, { method: 'DELETE', headers: { authorization: 'Bearer device-token' } }), deps, MAYA);
    expect(await unlike.json()).toEqual({ ok: true, on: false });
    const follow = await (await h.postCommand(post('/api/v1/command', { text: 'follow them', blurb_id: MAYA }, 'device-token'), deps)).json();
    expect(follow).toMatchObject({ ok: true, speech: 'Following.' });
    expect(store.setFollow).toHaveBeenCalledWith(USER_ID, '00000000-0000-4000-8000-000000000002', true, MAYA);
    const missing = await h.postLike(post(`/api/v1/blurbs/${MAYA}/like`, {}), deps, MAYA);
    expect(missing.status).toBe(401);
  });
});

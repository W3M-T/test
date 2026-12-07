import { describe, expect, it, vi } from 'vitest';
import { REPLY_MAX_MS } from '@poddn/core';
import { baseMime, clock, durationProblem, friendlyPostError, pickMimeType, publishPod, uploadPath, type PodClient } from '@/lib/recording';

function fakeClient(over: { uploadError?: string; rpcError?: string } = {}) {
  const upload = vi.fn(async () => ({ error: over.uploadError ? { message: over.uploadError } : null }));
  const rpc = vi.fn(async () => ({ error: over.rpcError ? { message: over.rpcError } : null }));
  const sb: PodClient = { storage: { from: vi.fn(() => ({ upload })) }, rpc };
  return { sb, upload, rpc, from: sb.storage.from as ReturnType<typeof vi.fn> };
}
const draft = { uid: 'u1', id: 'p1', blob: new Blob(['x'], { type: 'audio/webm;codecs=opus' }), mime: 'audio/webm;codecs=opus', durationMs: 12_400, caption: '  hot take  ', topic: 'tips', tags: ['Toddlers', 'made-up', 'dads'], isAnonymous: true };

describe('recorder format', () => {
  it('picks what the browser can record: webm (Chrome), mp4 (Safari), ogg (Firefox)', () => {
    expect(pickMimeType((t) => t.startsWith('audio/webm'))).toBe('audio/webm;codecs=opus');
    expect(pickMimeType((t) => t === 'audio/mp4')).toBe('audio/mp4');
    expect(pickMimeType((t) => t.startsWith('audio/ogg'))).toBe('audio/ogg;codecs=opus');
    expect(pickMimeType(() => false)).toBeNull();
    expect(pickMimeType(() => { throw new Error('nope'); })).toBeNull();
  });
  it('uploads under the author’s own folder with a matching extension and bare type', () => {
    expect(baseMime('audio/webm;codecs=opus')).toBe('audio/webm');
    expect(baseMime('')).toBe('audio/webm');
    expect(uploadPath('u1', 'p1', 'audio/mp4')).toBe('u1/p1.m4a');
    expect(uploadPath('u1', 'p1', 'audio/ogg;codecs=opus')).toBe('u1/p1.ogg');
  });
  it('enforces 3 seconds to 3 minutes and formats the clock', () => {
    expect(durationProblem(2_000)).toMatch(/3 seconds/);
    expect(durationProblem(3_000)).toBeNull();
    expect(durationProblem(3 * 60_000)).toBeNull();
    expect(durationProblem(4 * 60_000)).toBe('Pods can be up to 3 minutes.');
    expect(clock(64_900)).toBe('1:04');
  });
});

describe('publishPod (same path as the phone app)', () => {
  it('uploads to the private uploads bucket, then calls create_blurb', async () => {
    const { sb, upload, rpc, from } = fakeClient();
    expect(await publishPod(sb, draft)).toEqual({ ok: true });
    expect(from).toHaveBeenCalledWith('uploads');
    expect(upload).toHaveBeenCalledWith('u1/p1.webm', expect.any(Blob), { contentType: 'audio/webm', upsert: true });
    // the uploaded file itself carries the bare type the bucket allows
    const sent = (upload.mock.calls[0] as unknown as [string, Blob])[1];
    expect(sent.type).toBe('audio/webm');
    expect(rpc).toHaveBeenCalledWith('create_blurb', {
      p_id: 'p1', p_raw_path: 'u1/p1.webm', p_duration_ms: 12_400, p_caption: 'hot take', p_topic: 'tips',
      p_is_anonymous: true, p_tags: ['toddlers', 'dads'], // known tags only, lower-cased
    });
  });
  it('posts a voice reply under its parent pod', async () => {
    const { sb, rpc } = fakeClient();
    expect(await publishPod(sb, { ...draft, parentId: 'parent-1', maxMs: REPLY_MAX_MS })).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith('create_blurb', expect.objectContaining({ p_parent_id: 'parent-1', p_is_duet: false }));
  });
  it('holds replies to the reply cap', async () => {
    const { sb, upload } = fakeClient();
    const res = await publishPod(sb, { ...draft, durationMs: 90_000, parentId: 'parent-1', maxMs: REPLY_MAX_MS });
    expect(res).toEqual({ ok: false, error: 'Replies can be up to 60 seconds.' });
    expect(upload).not.toHaveBeenCalled();
  });
  it('treats a repeated post (retry) as success', async () => {
    const { sb } = fakeClient({ rpcError: 'duplicate key value violates unique constraint' });
    expect(await publishPod(sb, draft)).toEqual({ ok: true });
  });
  it('stops before creating the pod if the upload fails, with a readable reason', async () => {
    const { sb, rpc } = fakeClient({ uploadError: 'Failed to fetch' });
    expect(await publishPod(sb, draft)).toEqual({ ok: false, error: expect.stringMatching(/offline/) });
    expect(rpc).not.toHaveBeenCalled();
  });
  it('refuses too-short takes without uploading', async () => {
    const { sb, upload } = fakeClient();
    expect((await publishPod(sb, { ...draft, durationMs: 1_000 })).ok).toBe(false);
    expect(upload).not.toHaveBeenCalled();
  });
  it('maps database errors to plain language', () => {
    expect(friendlyPostError('You’re doing that too fast. Try again in a little while.')).toMatch(/posting fast/);
    expect(friendlyPostError('mime type audio/x-foo is not supported')).toMatch(/format/);
    expect(friendlyPostError('You can’t reply to that pod.')).toMatch(/may have been removed/);
    expect(friendlyPostError('Something specific')).toBe('Something specific');
  });
});

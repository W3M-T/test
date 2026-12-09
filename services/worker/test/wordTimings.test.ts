import { describe, expect, it } from 'vitest';
import { hasWordTimings, type TranscriptSegment } from '@poddn/core';
import { attachWordTimings } from '../src/ai/segments';
import type { Transcriber } from '../src/ai/transcribe';
import { addWordTimings, type WordTimingPod, type WordTimingStore } from '../src/ai/wordTimings';

const segs: TranscriptSegment[] = [
  { start: 0, end: 1500, text: 'Hey, quick thought.' },
  { start: 1600, end: 2400, text: 'I was twenty two.' },
];
const heard = [
  { word: 'Hey', start: 0, end: 0.4 }, { word: 'quick', start: 0.8, end: 1.1 }, { word: 'thought', start: 1.1, end: 1.5 },
  { word: 'I', start: 1.6, end: 1.7 }, { word: 'was', start: 1.7, end: 1.9 }, { word: '22', start: 1.9, end: 2.4 },
];

describe('attachWordTimings', () => {
  it('adds word times without touching the text or the segment times', () => {
    const r = attachWordTimings(segs, heard)!;
    expect(r.segments.map(({ start, end, text }) => ({ start, end, text }))).toEqual(segs);
    expect(r.segments[0]!.words).toEqual([
      { start: 0, end: 400, text: 'Hey,' }, { start: 800, end: 1100, text: 'quick' }, { start: 1100, end: 1500, text: 'thought.' },
    ]);
    // "twenty two." was heard as "22": those two words share the time left in the segment.
    expect(r.segments[1]!.words).toEqual([
      { start: 1600, end: 1700, text: 'I' }, { start: 1700, end: 1900, text: 'was' }, { start: 1900, end: 2150, text: 'twenty' }, { start: 2150, end: 2400, text: 'two.' },
    ]);
    expect(r.matched).toBe(5);
    expect(r.total).toBe(7);
    expect(hasWordTimings(r.segments)).toBe(true);
  });
  it('refuses when the audio says something else', () => {
    expect(attachWordTimings(segs, [{ word: 'completely', start: 0, end: 1 }, { word: 'different', start: 1, end: 2 }])).toBeNull();
    expect(attachWordTimings(segs, [])).toBeNull();
    expect(attachWordTimings([], heard)).toBeNull();
  });
});

function fakeStore(pods: WordTimingPod[]) {
  const saved: Record<string, TranscriptSegment[]> = {};
  const downloads: string[] = [];
  const store: WordTimingStore = {
    async page(after, limit) {
      return pods.filter((p) => !after || p.id > after).sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit).map((p) => ({ ...p }));
    },
    async download(bucket, path) { downloads.push(`${bucket}/${path}`); return Buffer.from('audio'); },
    async saveSegments(id, transcript, segments) {
      const pod = pods.find((p) => p.id === id);
      if (!pod || pod.transcript !== transcript) return false;
      pod.transcript_segments = segments;
      saved[id] = segments;
      return true;
    },
  };
  return { store, saved, downloads };
}
const pod = (id: string, over: Partial<WordTimingPod> = {}): WordTimingPod => ({
  id, duration_ms: 60_000, audio_bucket: 'audio', audio_path: `blurbs/${id}.m4a`, transcript: 'Hey, quick thought. I was twenty two.',
  transcript_segments: segs.map((s) => ({ ...s })), ...over,
});
function fakeTranscriber(words = heard) {
  const calls: string[] = [];
  const t: Transcriber = { async transcribe(path) { calls.push(path); return { text: 'x', language: 'en', segments: [], words, model: 'whisper-1' }; } };
  return { t, calls };
}

describe('addWordTimings (backfill)', () => {
  it('is a dry run unless told to write: no AI calls, no downloads, nothing saved', async () => {
    const { store, saved, downloads } = fakeStore([pod('a'), pod('b')]);
    const { t, calls } = fakeTranscriber();
    const r = await addWordTimings(store, t);
    expect(r).toMatchObject({ scanned: 2, wouldDo: 2, done: 0, minutes: 2 });
    expect(calls).toEqual([]);
    expect(downloads).toEqual([]);
    expect(saved).toEqual({});
  });
  it('times pods that need it and is idempotent', async () => {
    const pods = [pod('a'), pod('b', { transcript_segments: attachWordTimings(segs, heard)!.segments }), pod('c', { transcript_segments: [] }), pod('d', { audio_path: null })];
    const { store, saved } = fakeStore(pods);
    const { t, calls } = fakeTranscriber();
    const first = await addWordTimings(store, t, { write: true, pageSize: 2 });
    expect(first).toMatchObject({ scanned: 4, done: 1, already: 1, empty: 2, failed: 0 });
    expect(Object.keys(saved)).toEqual(['a']);
    expect(saved.a!.map((s) => s.text)).toEqual(segs.map((s) => s.text));
    expect(calls).toHaveLength(1);
    const again = await addWordTimings(store, t, { write: true });
    expect(again).toMatchObject({ done: 0, already: 2 });
    expect(calls).toHaveLength(1);
  });
  it('leaves pods alone when the text does not match, changed meanwhile, or transcription fails', async () => {
    const a = fakeStore([pod('a')]);
    expect(await addWordTimings(a.store, fakeTranscriber([{ word: 'nope', start: 0, end: 1 }]).t, { write: true })).toMatchObject({ mismatched: 1, done: 0 });
    expect(a.saved).toEqual({});

    const bPods = [pod('a')];
    const b = fakeStore(bPods);
    const edits: Transcriber = { async transcribe() { bPods[0]!.transcript = 'edited'; return { text: '', language: null, segments: [], words: heard, model: 'whisper-1' }; } };
    expect(await addWordTimings(b.store, edits, { write: true })).toMatchObject({ changed: 1, done: 0 });

    const c = fakeStore([pod('a'), pod('b')]);
    let n = 0;
    const flaky: Transcriber = { async transcribe() { if (n++ === 0) throw new Error('boom'); return { text: '', language: null, segments: [], words: heard, model: 'whisper-1' }; } };
    expect(await addWordTimings(c.store, flaky, { write: true })).toMatchObject({ failed: 1, done: 1 });
  });
  it('respects --limit and --id', async () => {
    const { store, saved } = fakeStore([pod('a'), pod('b'), pod('c')]);
    expect(await addWordTimings(store, fakeTranscriber().t, { write: true, limit: 1 })).toMatchObject({ done: 1 });
    expect(Object.keys(saved)).toEqual(['a']);
    expect(await addWordTimings(store, fakeTranscriber().t, { write: true, ids: ['c'] })).toMatchObject({ done: 1, scanned: 1 });
    expect(Object.keys(saved)).toEqual(['a', 'c']);
    await expect(addWordTimings(store, null, { write: true })).rejects.toThrow(/transcriber/);
  });
});

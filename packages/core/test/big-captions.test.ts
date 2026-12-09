import { describe, expect, it } from 'vitest';
import {
  activeChunkIndex, activeWordIndex, balanceLines, captionAt, captionChunks, captionClock, captionWidth, clockEnded, clockPause,
  clockPlay, clockRunning, clockSeek, clockSetRate, clockTime, hasWordTimings, needsCharacterBreaking, needsFallbackFont,
  heardOutcome, heardSince, parseCaptionSize, readOutcome, segmentWords, synthesizeSegments, CAPTION_LINE_CHARS, type TranscriptSegment,
} from '../src';

const seg = (start: number, end: number, text: string, words?: TranscriptSegment['words']): TranscriptSegment => ({ start, end, text, ...(words ? { words } : {}) });

describe('word timings', () => {
  it('uses stored word timings as they are', () => {
    const words = [{ start: 100, end: 300, text: 'So' }, { start: 320, end: 500, text: 'we' }, { start: 900, end: 1500, text: 'stopped.' }];
    expect(segmentWords(seg(100, 1500, 'So we stopped.', words))).toEqual(words);
    expect(hasWordTimings([seg(100, 1500, 'So we stopped.', words)])).toBe(true);
  });
  it('estimates words inside the segment when none are stored', () => {
    const s = seg(1000, 3000, 'He melted down every single night.');
    const ws = segmentWords(s);
    expect(ws.map((w) => w.text)).toEqual(['He', 'melted', 'down', 'every', 'single', 'night.']);
    expect(ws[0]!.start).toBe(1000);
    expect(ws.at(-1)!.end).toBe(3000);
    for (let i = 1; i < ws.length; i++) expect(ws[i]!.start).toBe(ws[i - 1]!.end);
    // Longer words get more of the time than short ones.
    const len = (i: number) => ws[i]!.end - ws[i]!.start;
    expect(len(1)).toBeGreaterThan(len(0));
    expect(hasWordTimings([s])).toBe(false);
  });
  it('falls back to estimating when stored words are broken', () => {
    const bad = [{ start: 500, end: 400, text: 'So' }, { start: 100, end: 200, text: 'we' }];
    const ws = segmentWords(seg(0, 1000, 'So we', bad));
    expect(ws.map((w) => w.text)).toEqual(['So', 'we']);
    expect(ws[0]!.start).toBe(0);
    expect(ws[1]!.end).toBe(1000);
    expect(segmentWords(seg(0, 1000, 'So we', [{ start: 0, end: 10, text: '  ' }])).length).toBe(2);
    expect(segmentWords(seg(0, 1000, ''))).toEqual([]);
  });
  it('works on segments made without any timestamps at all (old pods)', () => {
    const segs = synthesizeSegments('One two three four. Five six seven eight nine ten eleven twelve.', 12_000);
    const chunks = captionChunks(segs);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]!.start).toBe(0);
    expect(chunks.at(-1)!.end).toBe(12_000);
  });
});

describe('caption chunks', () => {
  const words = (pairs: [string, number, number][]) => pairs.map(([text, start, end]) => ({ text, start, end }));
  it('keeps phrases short: two lines at most, breaking at sentence ends', () => {
    const chunks = captionChunks([
      seg(0, 2400, "He'd melt down every single night."),
      seg(2400, 6000, 'So we stopped fighting bedtime and gave him a ten-minute warning instead.'),
    ]);
    expect(chunks.map((c) => c.text).join(' ')).toBe("He'd melt down every single night. So we stopped fighting bedtime and gave him a ten-minute warning instead.");
    for (const c of chunks) {
      expect(c.lines.length).toBeLessThanOrEqual(2);
      expect(captionWidth(c.text)).toBeLessThanOrEqual(CAPTION_LINE_CHARS.standard * 2 + 1);
      expect(c.lines.flat()).toEqual(c.words);
    }
    // A sentence never shares a phrase with the next one.
    expect(chunks.some((c) => /night\. So/.test(c.text))).toBe(false);
    // Phrases follow one another without overlapping.
    for (let i = 1; i < chunks.length; i++) expect(chunks[i]!.start).toBeGreaterThanOrEqual(chunks[i - 1]!.end);
  });
  it('balances the two lines', () => {
    const [chunk] = captionChunks([seg(0, 2000, 'so we stopped fighting bedtime')]);
    expect(chunk!.lines.map((l) => l.map((w) => w.text).join(' '))).toEqual(['so we stopped', 'fighting bedtime']);
    expect(balanceLines(chunk!.words.slice(0, 2), 16)).toHaveLength(1);
  });
  it('does not strand the last word or two of a sentence', () => {
    const chunks = captionChunks([seg(6500, 8640, "Press the mic and say what's on your mind.")]);
    expect(chunks.map((c) => c.text)).toEqual(['Press the mic and say', "what's on your mind."]);
  });
  it('starts a new phrase after a long pause', () => {
    const chunks = captionChunks([seg(0, 5000, 'well anyway', words([['well', 0, 400], ['anyway', 3000, 3600]]))]);
    expect(chunks.map((c) => c.text)).toEqual(['well', 'anyway']);
    // The first phrase stays up through the pause, until the next one starts.
    expect(chunks[0]!.end).toBeLessThanOrEqual(3000);
  });
  it('large captions hold fewer letters per phrase', () => {
    const segs = [seg(0, 6000, 'so we stopped fighting bedtime and gave him a ten-minute warning instead')];
    const std = captionChunks(segs, { lineChars: CAPTION_LINE_CHARS.standard });
    const large = captionChunks(segs, { lineChars: CAPTION_LINE_CHARS.large });
    expect(large.length).toBeGreaterThanOrEqual(std.length);
    for (const c of large) expect(captionWidth(c.text)).toBeLessThanOrEqual(CAPTION_LINE_CHARS.large * 2);
  });
  it('very fast speakers: fills the lines instead of flickering at every comma', () => {
    // 12 words in 1.8 s (≈ 6.7 words a second), a comma after every second word.
    const text = 'no, no, yes, so, we, go, ok, hm, ah, oh, hey, you.';
    const fast = captionChunks([seg(0, 1800, text)]);
    const slow = captionChunks([seg(0, 18_000, text)]);
    expect(fast.length).toBeLessThan(slow.length);
    for (const c of fast.slice(0, -1)) expect(c.words.length).toBeGreaterThanOrEqual(3);
    for (const c of fast) expect(c.lines.length).toBeLessThanOrEqual(2);
  });
  it('a single very long word still gets a phrase of its own', () => {
    const chunks = captionChunks([seg(0, 3000, 'well Llanfairpwllgwyngyllgogerychwyrndrobwll is far')]);
    expect(chunks.map((c) => c.text).join(' ')).toContain('Llanfairpwllgwyngyllgogerychwyrndrobwll');
    expect(chunks.find((c) => c.text.includes('Llanfair'))!.words).toHaveLength(1);
  });
  it('breaks scripts without spaces by character, and keeps punctuation with its character', () => {
    const text = '我们不再为睡觉时间争吵了,给他十分钟的提醒。';
    expect(needsCharacterBreaking(text)).toBe(true);
    expect(needsCharacterBreaking('bedtime')).toBe(false);
    const chunks = captionChunks([seg(0, 6000, text)]);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks.map((c) => c.text).join('')).toBe(text);
    for (const c of chunks) {
      expect(captionWidth(c.text)).toBeLessThanOrEqual(CAPTION_LINE_CHARS.standard * 2 + 2);
      expect(c.lines.length).toBeLessThanOrEqual(2);
      // No line starts with closing punctuation.
      for (const l of c.lines) expect(/^[,。,、]/.test(l[0]!.text)).toBe(false);
    }
    expect(needsFallbackFont(text)).toBe(true);
    expect(needsFallbackFont('مرحبا بالعالم')).toBe(true);
    expect(needsFallbackFont('So we stopped — voilà, déjà vu!')).toBe(false);
    // Arabic and Hindi have spaces: word-based as usual.
    expect(captionChunks([seg(0, 2000, 'नमस्ते दुनिया कैसे हो')])[0]!.words.map((w) => w.text)).toEqual(['नमस्ते', 'दुनिया', 'कैसे', 'हो']);
  });
  it('keeps Latin runs whole inside no-space text', () => {
    const ws = segmentWords(seg(0, 2000, '我用iPhone15拍的'));
    expect(ws.map((w) => w.text)).toEqual(['我', '用', 'iPhone15', '拍', '的']);
    expect(ws.slice(1).every((w) => w.glue)).toBe(true);
  });
  it('finds the phrase and the word being said', () => {
    const chunks = captionChunks([seg(0, 1000, 'so we stopped', words([['so', 0, 200], ['we', 250, 400], ['stopped', 500, 1000]])), seg(2000, 3000, 'fighting bedtime.')]);
    expect(activeChunkIndex(chunks, -5)).toBe(-1);
    expect(captionAt(chunks, 0, false)).toMatchObject({ index: 0, word: -1 });
    expect(captionAt(chunks, 300)).toMatchObject({ index: 0, word: 1 });
    expect(activeWordIndex(chunks[0]!, 450)).toBe(1); // between words: the last one said
    expect(captionAt(chunks, 1500)).toMatchObject({ index: 0, word: 2 }); // in the pause: still the last phrase
    expect(captionAt(chunks, 2500).index).toBe(1);
    expect(captionAt([], 100)).toEqual({ index: -1, chunk: null, word: -1 });
    expect(captionChunks(null)).toEqual([]);
    expect(captionChunks([seg(0, 100, '   ')])).toEqual([]);
  });
  it('reads the caption size setting', () => {
    expect(parseCaptionSize('large')).toBe('large');
    expect(parseCaptionSize('off')).toBe('off');
    expect(parseCaptionSize(undefined)).toBe('standard');
    expect(parseCaptionSize('huge')).toBe('standard');
  });
});

describe('the silent clock', () => {
  it('runs, pauses and stops at the end', () => {
    let c = captionClock(10_000);
    expect(clockRunning(c)).toBe(false);
    expect(clockTime(c, 5000)).toBe(0);
    c = clockPlay(c, 1000);
    expect(clockTime(c, 3500)).toBe(2500);
    c = clockPause(c, 3500);
    expect(clockTime(c, 9999)).toBe(2500);
    c = clockPlay(c, 10_000);
    expect(clockTime(c, 10_500)).toBe(3000);
    expect(clockTime(c, 60_000)).toBe(10_000);
    expect(clockEnded(c, 60_000)).toBe(true);
    expect(clockEnded(c, 10_500)).toBe(false);
  });
  it('seeks and changes speed without jumping', () => {
    let c = clockPlay(captionClock(60_000), 0);
    c = clockSetRate(c, 2, 1000);
    expect(clockTime(c, 1000)).toBe(1000);
    expect(clockTime(c, 2000)).toBe(3000);
    c = clockSeek(c, 30_000, 2000);
    expect(clockTime(c, 2500)).toBe(31_000);
    c = clockSeek(clockPause(c, 2500), 999_999, 3000);
    expect(clockTime(c, 4000)).toBe(60_000);
    expect(clockRunning(c)).toBe(false);
  });
  it('starts at a given position (where sound was turned off), and replays from the top once ended', () => {
    let c = captionClock(10_000, 4200, 1.5);
    expect(clockTime(c, 0)).toBe(4200);
    c = clockPlay(c, 0);
    expect(clockTime(c, 1000)).toBe(5700);
    c = clockPause(c, 100_000);
    expect(clockTime(c, 100_000)).toBe(10_000);
    c = clockPlay(c, 200_000);
    expect(clockTime(c, 200_500)).toBe(750);
  });
});

describe('silent reads', () => {
  it('ignores swipe-pasts, caps at the pod length and knows a full read', () => {
    expect(readOutcome(1200, 60_000)).toMatchObject({ record: false });
    expect(readOutcome(20_000, 60_000)).toEqual({ record: true, read_ms: 20_000, completed: false });
    expect(readOutcome(58_000, 60_000)).toEqual({ record: true, read_ms: 58_000, completed: true });
    expect(readOutcome(90_000, 60_000)).toEqual({ record: true, read_ms: 60_000, completed: true });
  });
});

describe('a listen after the sound comes on part-way', () => {
  it('counts only from where the sound came on', () => {
    expect(heardSince(20_000, 8_000, 20_000)).toBe(12_000);
    expect(heardSince(25_000, 8_000, 20_000)).toBe(12_000);
    expect(heardSince(5_000, 8_000, 20_000)).toBe(0);
    expect(heardSince(9_000, 0, 20_000)).toBe(9_000);
  });
  it('judges completion on what was heard, not on reaching the end', () => {
    expect(heardOutcome(12_000, 20_000)).toEqual({ listened_ms: 12_000, completed: false });
    expect(heardOutcome(19_000, 20_000)).toEqual({ listened_ms: 19_000, completed: true });
    expect(heardOutcome(30_000, 20_000)).toEqual({ listened_ms: 20_000, completed: true });
    // Long pods complete at the 90-second hook, as for any listen.
    expect(heardOutcome(95_000, 180_000).completed).toBe(true);
    expect(heardOutcome(60_000, 180_000).completed).toBe(false);
  });
});

/**
 * Big captions: the pod's words a few at a time, large enough to read at arm's length, with the
 * word being said picked out. Shared by the website and the app so both break lines and keep time
 * the same way.
 *
 *  - `segmentWords`   words with timings for a transcript segment: the recognizer's when stored,
 *                     estimated inside the segment when not (older pods, text-only models).
 *  - `captionChunks`  those words grouped into short on-screen phrases of at most two lines.
 *  - `captionClock*`  a pausable clock that stands in for the audio while the sound is off, so
 *                     captions can run without the audio file being fetched at all.
 */
import { isCompletedListen } from './ranking';
import type { TranscriptSegment, TranscriptWord } from './types';

export interface CaptionWord extends TranscriptWord {
  /** Joined to the word before without a space (scripts written without spaces). */
  glue?: boolean;
}

export interface CaptionChunk {
  start: number;
  end: number;
  words: CaptionWord[];
  /** The same words laid out in one or two balanced lines. */
  lines: CaptionWord[][];
  text: string;
}

export type CaptionSize = 'standard' | 'large' | 'off';
export const CAPTION_SIZES: readonly CaptionSize[] = ['standard', 'large', 'off'];
export const DEFAULT_CAPTION_SIZE: CaptionSize = 'standard';
export function parseCaptionSize(raw: unknown): CaptionSize {
  return raw === 'large' || raw === 'off' || raw === 'standard' ? raw : DEFAULT_CAPTION_SIZE;
}
/** Roughly how many Latin letters fit on one line of a phone at each size. */
export const CAPTION_LINE_CHARS: Record<Exclude<CaptionSize, 'off'>, number> = { standard: 16, large: 13 };

// Scripts written without spaces between words: broken by character, not by word.
const NO_SPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}　-〿＀-￯]/u;
const COMBINING = /^[\p{M}‍️]$/u;
/** Punctuation that can't start a line (it stays with the character before). */
const TRAILING_PUNCT = /^[、。，！？：；」』）】,.!?;:)\]ฯๆ]+$/u;
const SENTENCE_END = /[.!?…。！？]["'”’)\]」』]*$/u;
const CLAUSE_END = /[,;:–—、，；：]["'”’)\]]*$/u;

/** Text contains a script written without spaces (Chinese, Japanese, Thai…). */
export function needsCharacterBreaking(text: string): boolean {
  return NO_SPACE.test(text);
}

/** Text may need a font beyond the brand face (anything outside Latin, Greek and Cyrillic). */
export function needsFallbackFont(text: string): boolean {
  return /[^\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]/u.test(text);
}

/** Display width in Latin-letter units: wide scripts count double, combining marks nothing. */
export function captionWidth(text: string): number {
  let n = 0;
  for (const ch of text) n += COMBINING.test(ch) ? 0 : WIDE.test(ch) ? 2 : 1;
  return n;
}

/** Split text into display tokens: space-separated words, or single characters for no-space scripts. */
function tokenize(text: string): { text: string; glue: boolean }[] {
  const out: { text: string; glue: boolean }[] = [];
  for (const raw of text.trim().split(/\s+/)) {
    if (!raw) continue;
    if (!NO_SPACE.test(raw)) {
      out.push({ text: raw, glue: false });
      continue;
    }
    // Character by character, keeping Latin runs (names, numbers) and combining marks whole.
    let first = true;
    let run = '';
    const push = (t: string) => {
      if (!t) return;
      const prev = out.at(-1);
      if (!first && prev && TRAILING_PUNCT.test(t)) prev.text += t;
      else out.push({ text: t, glue: !first });
      first = false;
    };
    for (const ch of raw) {
      if (COMBINING.test(ch)) {
        if (run) run += ch;
        else if (out.length && !first) out[out.length - 1]!.text += ch;
        else run = ch;
      } else if (NO_SPACE.test(ch) || TRAILING_PUNCT.test(ch) || WIDE.test(ch)) {
        push(run);
        run = '';
        push(ch);
      } else {
        run += ch;
      }
    }
    push(run);
  }
  return out;
}

/** How long a token takes to say, relative to others: its length, plus a beat after punctuation. */
function weight(token: string): number {
  return Math.max(1, captionWidth(token.replace(/[^\p{L}\p{N}]/gu, ''))) + 1.5 + (SENTENCE_END.test(token) ? 2 : CLAUSE_END.test(token) ? 1 : 0);
}

/** Give `tokens` a share each of [start, end), in proportion to how long they are to say. */
function spread(tokens: { text: string; glue: boolean }[], start: number, end: number): CaptionWord[] {
  const span = Math.max(0, end - start);
  const weights = tokens.map((t) => weight(t.text));
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  let acc = 0;
  return tokens.map((t, i) => {
    const s = Math.round(start + (span * acc) / total);
    acc += weights[i]!;
    const e = Math.round(start + (span * acc) / total);
    const w: CaptionWord = { text: t.text, start: s, end: Math.max(e, s) };
    if (t.glue) w.glue = true;
    return w;
  });
}

/** Stored word timings are usable: one per word, in order, inside the pod. */
function validWords(words: readonly TranscriptWord[] | undefined): words is readonly TranscriptWord[] {
  if (!Array.isArray(words) || words.length === 0) return false;
  let last = -1;
  for (const w of words) {
    if (!w || typeof w.text !== 'string' || !w.text.trim()) return false;
    if (!Number.isFinite(w.start) || !Number.isFinite(w.end) || w.start < 0 || w.end < w.start || w.start < last) return false;
    last = w.start;
  }
  return true;
}

/**
 * The words of one segment with a time each. Uses the stored word timings when they're there and
 * sound; otherwise estimates them inside the segment (longer words and sentence ends get more time).
 */
export function segmentWords(seg: TranscriptSegment): CaptionWord[] {
  if (validWords(seg.words)) {
    const out: CaptionWord[] = [];
    for (const w of seg.words) {
      const tokens = tokenize(w.text);
      if (tokens.length <= 1) out.push({ text: w.text.trim(), start: w.start, end: w.end });
      else out.push(...spread(tokens, w.start, w.end));
    }
    return out;
  }
  return spread(tokenize(seg.text ?? ''), seg.start, seg.end);
}

/** True when any segment carries real (recognizer) word timings. */
export function hasWordTimings(segments: readonly TranscriptSegment[] | null | undefined): boolean {
  return !!segments?.some((s) => validWords(s.words));
}

export interface ChunkOptions {
  /** Width of one line, in Latin letters (see CAPTION_LINE_CHARS). */
  lineChars?: number;
  maxLines?: number;
  /** A pause this long always starts a new phrase. */
  maxGapMs?: number;
  /** Phrases shorter than this keep taking words past a comma, so fast talkers don't flicker. */
  minMs?: number;
}

const chunkText = (words: readonly CaptionWord[]) => words.reduce((t, w, i) => t + (i === 0 || w.glue ? '' : ' ') + w.text, '');
const lineWidth = (words: readonly CaptionWord[]) => captionWidth(chunkText(words));

/** Break a phrase into at most two lines of about the same width, never splitting a word. */
export function balanceLines(words: readonly CaptionWord[], lineChars: number): CaptionWord[][] {
  if (words.length <= 1 || lineWidth(words) <= lineChars) return [words.slice()];
  let best = 1;
  let bestCost = Number.POSITIVE_INFINITY;
  for (let i = 1; i < words.length; i++) {
    const a = lineWidth(words.slice(0, i));
    const b = lineWidth(words.slice(i));
    // Over-long lines cost most; after that, the more even the better.
    const cost = Math.max(0, a - lineChars) * 10 + Math.max(0, b - lineChars) * 10 + Math.abs(a - b);
    if (cost < bestCost) { bestCost = cost; best = i; }
  }
  return [words.slice(0, best), words.slice(best)];
}

/**
 * Group a transcript into short on-screen phrases. A phrase ends at the end of a sentence, at a
 * comma once it has a few words, at a long pause, or when two lines are full. Very fast speech
 * fills the lines rather than breaking at every comma, so nothing flashes by.
 */
export function captionChunks(segments: readonly TranscriptSegment[] | null | undefined, opts: ChunkOptions = {}): CaptionChunk[] {
  const lineChars = opts.lineChars ?? CAPTION_LINE_CHARS.standard;
  const capacity = lineChars * (opts.maxLines ?? 2);
  const maxGapMs = opts.maxGapMs ?? 700;
  const minMs = opts.minMs ?? 900;
  const sorted = (segments ?? []).filter((s) => s && typeof s.text === 'string' && s.text.trim() && s.end >= s.start).slice().sort((a, b) => a.start - b.start);

  const words: (CaptionWord & { segEnd?: boolean })[] = [];
  for (const seg of sorted) {
    const ws: (CaptionWord & { segEnd?: boolean })[] = segmentWords(seg);
    if (ws.length) ws[ws.length - 1] = { ...ws[ws.length - 1]!, segEnd: true };
    words.push(...ws);
  }

  // Phrases as word lists first; `ranOut[i]` marks a phrase that ended only because the lines were full.
  const groups: CaptionWord[][] = [];
  const ranOut: boolean[] = [];
  let cur: CaptionWord[] = [];
  let prevSegEnd = false;
  const flush = (full = false) => {
    if (!cur.length) return;
    groups.push(cur);
    ranOut.push(full);
    cur = [];
  };
  for (const w of words) {
    const { segEnd, ...word } = w;
    const prev = cur.at(-1);
    if (prev) {
      const lasted = prev.end - cur[0]!.start;
      const full = lineWidth([...cur, word]) > capacity;
      const pause = word.start - prev.end > maxGapMs;
      const sentence = SENTENCE_END.test(prev.text);
      const soft = (CLAUSE_END.test(prev.text) || prevSegEnd) && cur.length >= 2 && lasted >= minMs;
      if (pause || sentence || soft) flush();
      else if (full) flush(true);
    }
    cur.push(word);
    prevSegEnd = !!segEnd;
  }
  flush();

  // Don't strand a word or two on their own after a full phrase: share the words out evenly.
  for (let i = 0; i + 1 < groups.length; i++) {
    const a = groups[i]!;
    const b = groups[i + 1]!;
    if (!ranOut[i] || b.length > 2 || a.length < 3) continue;
    const all = [...a, ...b];
    let best = a.length;
    let bestCost = Number.POSITIVE_INFINITY;
    for (let k = 2; k < all.length; k++) {
      const wa = lineWidth(all.slice(0, k));
      const wb = lineWidth(all.slice(k));
      if (wa > capacity || wb > capacity) continue;
      const cost = Math.abs(wa - wb) - (CLAUSE_END.test(all[k - 1]!.text) ? 6 : 0);
      if (cost < bestCost) { bestCost = cost; best = k; }
    }
    groups[i] = all.slice(0, best);
    groups[i + 1] = all.slice(best);
  }
  const chunks: CaptionChunk[] = groups.map((g) => ({
    start: g[0]!.start, end: Math.max(g.at(-1)!.end, g[0]!.start), words: g, lines: balanceLines(g, lineChars), text: chunkText(g),
  }));

  // Keep time moving forwards, and let a phrase stay up through the pause after it (never past
  // the next one), so the screen isn't blank between phrases.
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i]!;
    const next = chunks[i + 1];
    if (next && next.start < c.start) next.start = c.start;
    if (next) c.end = Math.max(Math.min(c.end, next.start), c.start);
  }
  return chunks;
}
/** Index of the phrase on screen at `ms` (the last one that has started), or -1 before the first. */
export function activeChunkIndex(chunks: readonly CaptionChunk[], ms: number): number {
  let lo = 0;
  let hi = chunks.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (chunks[mid]!.start <= ms) { found = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return found;
}

/** Index within the phrase of the word being said at `ms` (the last one that has started), or -1. */
export function activeWordIndex(chunk: CaptionChunk, ms: number): number {
  let found = -1;
  for (let i = 0; i < chunk.words.length; i++) {
    if (chunk.words[i]!.start <= ms) found = i;
    else break;
  }
  return found;
}

/**
 * What to put on screen at `ms`: the phrase, and which of its words is being said. Before the pod
 * starts (`started` false) it's the first phrase with nothing picked out.
 */
export function captionAt(chunks: readonly CaptionChunk[], ms: number, started = true): { index: number; chunk: CaptionChunk | null; word: number } {
  if (chunks.length === 0) return { index: -1, chunk: null, word: -1 };
  if (!started) return { index: 0, chunk: chunks[0]!, word: -1 };
  const index = Math.max(0, activeChunkIndex(chunks, ms));
  const chunk = chunks[index]!;
  return { index, chunk, word: activeWordIndex(chunk, ms) };
}

// ------------------------------------------------------------------ the silent clock

/** A pausable clock: where the captions are while no audio is playing. Plain data, no timers. */
export interface CaptionClock {
  /** Position (ms) when last paused, sought or re-rated. */
  baseMs: number;
  /** Wall-clock time (ms) it was last started, or null while paused. */
  startedAt: number | null;
  rate: number;
  durationMs: number;
}

export function captionClock(durationMs: number, atMs = 0, rate = 1): CaptionClock {
  const d = Math.max(0, durationMs);
  return { baseMs: Math.max(0, Math.min(atMs, d || atMs)), startedAt: null, rate, durationMs: d };
}

/** Position at wall-clock `now`, never past the end. */
export function clockTime(c: CaptionClock, now: number): number {
  const t = c.baseMs + (c.startedAt !== null ? Math.max(0, now - c.startedAt) * c.rate : 0);
  return c.durationMs > 0 ? Math.min(t, c.durationMs) : t;
}

export function clockRunning(c: CaptionClock): boolean {
  return c.startedAt !== null;
}

export function clockEnded(c: CaptionClock, now: number): boolean {
  return c.durationMs > 0 && clockTime(c, now) >= c.durationMs;
}

/** Start (or carry on). At the end, it starts over, like pressing play on a finished pod. */
export function clockPlay(c: CaptionClock, now: number): CaptionClock {
  if (c.startedAt !== null) return c;
  const at = clockTime(c, now);
  return { ...c, baseMs: c.durationMs > 0 && at >= c.durationMs ? 0 : at, startedAt: now };
}

export function clockPause(c: CaptionClock, now: number): CaptionClock {
  return { ...c, baseMs: clockTime(c, now), startedAt: null };
}

export function clockSeek(c: CaptionClock, ms: number, now: number): CaptionClock {
  const t = Math.max(0, c.durationMs > 0 ? Math.min(ms, c.durationMs) : ms);
  return { ...c, baseMs: t, startedAt: c.startedAt !== null ? now : null };
}

export function clockSetRate(c: CaptionClock, rate: number, now: number): CaptionClock {
  return { ...c, baseMs: clockTime(c, now), startedAt: c.startedAt !== null ? now : null, rate };
}

// ------------------------------------------------------------------ silent reads

/** Under this, someone was only swiping past. */
export const READ_MIN_MS = 2000;

/**
 * Whether time spent reading a pod with the sound off is worth recording, and whether they read
 * it to the end. A read is never a listen (see ReadEvent).
 */
export function readOutcome(readMs: number, durationMs: number): { record: boolean; read_ms: number; completed: boolean } {
  const ms = Math.max(0, Math.round(durationMs > 0 ? Math.min(readMs, durationMs) : readMs));
  return { record: ms >= READ_MIN_MS, read_ms: ms, completed: durationMs > 0 && ms >= durationMs * 0.9 };
}

/**
 * How much of a pod was actually heard when the sound came on part-way through: from where it
 * came on (`unmuteMs`) to the furthest point reached. What was read before that is a read
 * (readOutcome), and never part of the listen.
 */
export function heardSince(furthestMs: number, unmuteMs: number, durationMs: number): number {
  const end = durationMs > 0 ? Math.min(furthestMs, durationMs) : furthestMs;
  return Math.max(0, Math.round(end - Math.max(0, unmuteMs)));
}

/**
 * The listen to report for a pod that was partly read with the sound off: only the heard time,
 * and "completed" judged on that alone, so reading most of a pod and hearing its last seconds
 * isn't a completed listen.
 */
export function heardOutcome(heardMs: number, durationMs: number): { listened_ms: number; completed: boolean } {
  const ms = Math.max(0, Math.round(durationMs > 0 ? Math.min(heardMs, durationMs) : heardMs));
  return { listened_ms: ms, completed: isCompletedListen(ms, durationMs) };
}

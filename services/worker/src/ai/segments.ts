import { synthesizeSegments, type TranscriptSegment } from '@poddn/core';

export interface TimedWord {
  word: string;
  /** seconds */
  start: number;
  end: number;
}

const norm = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Turn word-level timestamps into caption segments (≈ one short line each).
 *
 * `text` is the punctuated transcript (or, for demo clips, the original script). Its
 * tokens are aligned to the timed words so captions keep punctuation and casing, while
 * timing comes from the recognizer. Unmatched words fall back to the recognizer's form.
 */
export function buildSegments(
  text: string,
  words: readonly TimedWord[],
  durationMs: number,
  opts: { maxWords?: number; maxGapMs?: number } = {},
): TranscriptSegment[] {
  const maxWords = opts.maxWords ?? 9;
  const maxGapMs = opts.maxGapMs ?? 700;
  const clean = text.trim();
  if (words.length === 0) return clean ? synthesizeSegments(clean, durationMs, maxWords) : [];

  const tokens = clean ? clean.split(/\s+/) : [];
  let ti = 0;
  const aligned: { text: string; start: number; end: number; matched: boolean }[] = [];
  for (const w of words) {
    const wn = norm(w.word);
    let matched = false;
    for (let j = ti; j < Math.min(tokens.length, ti + 4); j++) {
      if (norm(tokens[j]!) === wn) {
        // Tokens skipped since the last match belong to the previous, unmatched word
        // (e.g. the recognizer wrote "22" where the transcript says "twenty two.").
        const prev = aligned.at(-1);
        if (j > ti && prev && !prev.matched) prev.text = tokens.slice(ti, j).join(' ');
        aligned.push({ text: tokens[j]!, start: w.start * 1000, end: w.end * 1000, matched: true });
        ti = j + 1;
        matched = true;
        break;
      }
    }
    if (!matched) aligned.push({ text: w.word.trim(), start: w.start * 1000, end: w.end * 1000, matched: false });
  }
  const last = aligned.at(-1);
  if (last && !last.matched && ti < tokens.length) last.text = tokens.slice(ti).join(' ');

  const segments: TranscriptSegment[] = [];
  let cur: typeof aligned = [];
  const flush = () => {
    if (!cur.length) return;
    const start = Math.round(cur[0]!.start);
    const end = Math.round(Math.max(cur.at(-1)!.end, start + 1));
    segments.push({ start, end, text: cur.map((w) => w.text).join(' ') });
    cur = [];
  };
  const endsSentence = (t: string | undefined) => !!t && /[.!?…]["')\]]?$/.test(t);
  for (let i = 0; i < aligned.length; i++) {
    const w = aligned[i]!;
    const prev = cur.at(-1);
    if (prev) {
      const gap = w.start - prev.end;
      // Don't strand a word or two on their own line: if the sentence ends within the
      // next two words, let this line run a little long.
      const sentenceSoon = endsSentence(w.text) || endsSentence(aligned[i + 1]?.text);
      const full = cur.length >= maxWords && !(sentenceSoon && cur.length < maxWords + 2);
      const clauseEnd = /[,;:–—]$/.test(prev.text) && cur.length >= 5;
      if (full || endsSentence(prev.text) || clauseEnd || gap > maxGapMs) flush();
    }
    cur.push(w);
  }
  flush();

  // Keep segments monotonic and inside the clip.
  let lastEnd = 0;
  for (const s of segments) {
    s.start = Math.max(s.start, lastEnd);
    s.end = Math.max(s.end, s.start + 1);
    if (durationMs > 0) s.end = Math.min(s.end, Math.max(durationMs, s.start + 1));
    lastEnd = s.end;
  }
  return segments;
}

const LANGUAGE_CODES: Record<string, string> = {
  english: 'en', spanish: 'es', french: 'fr', german: 'de', portuguese: 'pt', italian: 'it', dutch: 'nl',
  japanese: 'ja', korean: 'ko', chinese: 'zh', hindi: 'hi', arabic: 'ar', russian: 'ru', turkish: 'tr',
  polish: 'pl', swedish: 'sv', indonesian: 'id', vietnamese: 'vi', ukrainian: 'uk', tagalog: 'tl',
  yoruba: 'yo', swahili: 'sw', hebrew: 'he', greek: 'el', thai: 'th', danish: 'da', norwegian: 'no', finnish: 'fi',
};

/** Recognizers report "english"; we store ISO 639-1 ("en"). */
export function toLanguageCode(lang: string | null | undefined): string | null {
  if (!lang) return null;
  const l = lang.trim().toLowerCase();
  if (/^[a-z]{2}$/.test(l)) return l;
  return LANGUAGE_CODES[l] ?? null;
}

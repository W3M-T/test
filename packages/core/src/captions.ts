import type { TranscriptSegment } from './types';

/** Index of the segment playing at `ms`, or -1. Binary search; segments are sorted. */
export function activeSegmentIndex(segments: readonly TranscriptSegment[], ms: number): number {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid]!;
    if (ms < seg.start) hi = mid - 1;
    else if (ms >= seg.end) lo = mid + 1;
    else return mid;
  }
  // Between segments: keep showing the previous one so captions don't flicker.
  return hi >= 0 && hi < segments.length ? hi : -1;
}

/** Split a plain transcript into evenly-timed segments when no timestamps exist. */
export function synthesizeSegments(transcript: string, durationMs: number, maxWords = 9): TranscriptSegment[] {
  const words = transcript.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0 || durationMs <= 0) return [];
  const chunks: string[] = [];
  let current: string[] = [];
  for (const w of words) {
    current.push(w);
    if (current.length >= maxWords || /[.!?]$/.test(w)) {
      chunks.push(current.join(' '));
      current = [];
    }
  }
  if (current.length) chunks.push(current.join(' '));
  const perWord = durationMs / words.length;
  let t = 0;
  return chunks.map((text) => {
    const len = text.split(' ').length * perWord;
    const seg = { start: Math.round(t), end: Math.round(t + len), text };
    t += len;
    return seg;
  });
}

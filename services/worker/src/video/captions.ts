import type { TranscriptSegment } from '@poddn/core';

/** One on-screen caption: a short phrase shown from `start` to `end` (ms). */
export interface Cue {
  start: number;
  end: number;
  text: string;
}

export interface ChunkOptions {
  /** Most characters on screen at once (≈ two lines at the caption size). */
  maxChars?: number;
  /** Shortest time a cue stays up, in ms (stretched into any silence that follows). */
  minMs?: number;
}

/**
 * Split transcript segments into short, readable cues. A long segment becomes several cues
 * of at most `maxChars`, broken at word boundaries, each given a share of the segment's time
 * proportional to its length. Short cues are held a little longer when there's silence after.
 */
export function chunkCaptions(segments: readonly TranscriptSegment[], opts: ChunkOptions = {}): Cue[] {
  const maxChars = opts.maxChars ?? 38;
  const minMs = opts.minMs ?? 700;
  const cues: Cue[] = [];
  const sorted = [...segments].filter((s) => s.text?.trim() && s.end > s.start).sort((a, b) => a.start - b.start);
  for (const seg of sorted) {
    const words = seg.text.replace(/\s+/g, ' ').trim().split(' ');
    const parts: string[] = [];
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (next.length > maxChars && line) {
        parts.push(line);
        line = w;
      } else {
        line = next;
      }
    }
    if (line) parts.push(line);
    const total = parts.reduce((n, p) => n + p.length, 0) || 1;
    let t = seg.start;
    parts.forEach((p, i) => {
      const end = i === parts.length - 1 ? seg.end : Math.round(t + ((seg.end - seg.start) * p.length) / total);
      cues.push({ start: Math.round(t), end, text: p });
      t = end;
    });
  }
  // No overlaps; stretch very short cues into the gap after them.
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i]!;
    const nextStart = cues[i + 1]?.start ?? Number.POSITIVE_INFINITY;
    if (c.end > nextStart) c.end = nextStart;
    if (c.end - c.start < minMs) c.end = Math.min(c.start + minMs, nextStart);
  }
  return cues.filter((c) => c.end > c.start);
}

/** ASS timestamp: H:MM:SS.cc */
export function assTime(ms: number): string {
  const cs = Math.max(0, Math.round(ms / 10));
  const h = Math.floor(cs / 360000);
  const m = Math.floor((cs % 360000) / 6000);
  const s = Math.floor((cs % 6000) / 100);
  const c = cs % 100;
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
}

/** Make transcript text safe inside an ASS Dialogue line (no override blocks, no hard breaks). */
export function assText(text: string): string {
  return text
    .replace(/\\/g, '⧵') // a backslash would start an escape (\N, \h); show a lookalike
    .replace(/[{}]/g, (b) => (b === '{' ? '(' : ')'))
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

export interface AssLayout {
  width: number;
  height: number;
  /** Distance from the top of the frame to the top of the caption block. */
  top: number;
  /** Left/right margins. */
  margin: number;
  fontSize: number;
  fontName: string;
}

/** A complete .ass subtitle file: white, bold, centred captions anchored at `top`. */
export function toAss(cues: readonly Cue[], layout: AssLayout): string {
  const head = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${layout.width}`,
    `PlayResY: ${layout.height}`,
    'WrapStyle: 0',
    'ScaledBorderAndShadow: yes',
    'YCbCr Matrix: TV.709',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    // Alignment 8 = top centre, so MarginV is the distance from the top and text grows downwards.
    `Style: Caption,${layout.fontName},${layout.fontSize},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,0,3,8,${layout.margin},${layout.margin},${layout.top},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];
  const lines = cues.map((c) => `Dialogue: 0,${assTime(c.start)},${assTime(c.end)},Caption,,0,0,0,,${assText(c.text)}`);
  return `${[...head, ...lines].join('\n')}\n`;
}

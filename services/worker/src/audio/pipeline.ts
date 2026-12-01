/**
 * The Poddn audio pipeline. Every upload comes out the same way:
 *   trimmed leading/trailing silence → −16 LUFS (true peak −1.5 dB) → mono 44.1 kHz AAC
 *   in an .m4a with the moov atom up front (instant streaming), plus 64 waveform bars.
 *
 * Consistent loudness matters more than usual here: open-ear glasses speakers make
 * volume jumps between speakers really unpleasant.
 */
import { WAVEFORM_BARS } from '@poddn/core';
import { probe, run } from './ffmpeg';
import { computePeaks, f32leToSamples } from './peaks';

export const TARGET_LUFS = -16;
export const TARGET_TP = -1.5;
export const TARGET_LRA = 11;
const SILENCE_DB = -50;
const SILENCE_MIN_S = 0.3;
const PAD_S = 0.15;

export interface PipelineOptions {
  bitrate?: string;
  bars?: number;
}

export interface PipelineResult {
  outputPath: string;
  durationMs: number;
  peaks: number[];
  trimmedStartMs: number;
  trimmedEndMs: number;
  inputLufs: number | null;
}

interface LoudnormMeasure {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

/** Parse the JSON block loudnorm prints at the end of stderr. */
export function parseLoudnorm(stderr: string): LoudnormMeasure | null {
  const start = stderr.lastIndexOf('{');
  const end = stderr.lastIndexOf('}');
  if (start < 0 || end < start) return null;
  try {
    const json = JSON.parse(stderr.slice(start, end + 1)) as Partial<LoudnormMeasure>;
    if (!json.input_i || !json.input_tp || !json.input_lra || !json.input_thresh || !json.target_offset) return null;
    const finite = [json.input_i, json.input_tp, json.input_lra, json.input_thresh, json.target_offset].every((v) =>
      Number.isFinite(Number.parseFloat(v!)),
    );
    return finite ? (json as LoudnormMeasure) : null;
  } catch {
    return null;
  }
}

/**
 * From silencedetect output, work out how much leading/trailing silence to cut.
 * Only silence touching the very start / very end is trimmed — pauses mid-thought stay.
 */
export function silenceWindow(stderr: string, durationS: number): { startS: number; endS: number } {
  const starts = [...stderr.matchAll(/silence_start:\s*(-?[\d.]+)/g)].map((m) => Number.parseFloat(m[1]!));
  const ends = [...stderr.matchAll(/silence_end:\s*([\d.]+)/g)].map((m) => Number.parseFloat(m[1]!));
  let startS = 0;
  let endS = durationS;
  if (starts.length && starts[0]! <= 0.05 && ends.length) {
    startS = Math.max(0, ends[0]! - PAD_S);
  }
  const lastStart = starts.at(-1);
  // A trailing silence either has no matching end, or ends at the very end of the file.
  if (lastStart != null && lastStart > startS) {
    const pairedEnd = ends.length >= starts.length ? ends[starts.length - 1] : undefined;
    if (pairedEnd == null || pairedEnd >= durationS - 0.05) endS = Math.min(durationS, lastStart + PAD_S);
  }
  // Never trim away (almost) everything: fall back to the untrimmed window.
  if (endS - startS < 0.5) return { startS: 0, endS: durationS };
  return { startS, endS };
}

export async function processAudioFile(inputPath: string, outputPath: string, opts: PipelineOptions = {}): Promise<PipelineResult> {
  const bitrate = opts.bitrate ?? '64k';
  const bars = opts.bars ?? WAVEFORM_BARS;
  const input = await probe(inputPath);
  if (!input.codec) throw new Error('No audio stream found in upload');
  const durationS = input.durationMs / 1000;

  // Pass 1: find leading/trailing silence and measure loudness in one decode.
  const analysis = await run('ffmpeg', [
    '-hide_banner', '-nostats', '-i', inputPath, '-vn', '-ac', '1',
    '-af', `silencedetect=noise=${SILENCE_DB}dB:d=${SILENCE_MIN_S},loudnorm=I=${TARGET_LUFS}:TP=${TARGET_TP}:LRA=${TARGET_LRA}:print_format=json`,
    '-f', 'null', '-',
  ]);
  const window = durationS > 0 ? silenceWindow(analysis.stderr, durationS) : { startS: 0, endS: 0 };
  const measured = parseLoudnorm(analysis.stderr);

  // Pass 2: trim + linear (two-pass) loudness normalization + encode.
  const loudnorm = measured
    ? `loudnorm=I=${TARGET_LUFS}:TP=${TARGET_TP}:LRA=${TARGET_LRA}:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}` +
      `:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`
    : `loudnorm=I=${TARGET_LUFS}:TP=${TARGET_TP}:LRA=${TARGET_LRA}`;
  const trimArgs = durationS > 0 ? ['-ss', window.startS.toFixed(3), '-to', window.endS.toFixed(3)] : [];
  await run('ffmpeg', [
    '-hide_banner', '-nostats', '-y', ...trimArgs, '-i', inputPath, '-vn', '-map_metadata', '-1',
    '-af', `${loudnorm},aresample=44100`,
    '-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', bitrate, '-movflags', '+faststart',
    outputPath,
  ]);

  // Pass 3: decode the result at low rate for waveform bars.
  const out = await probe(outputPath);
  const pcm = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', outputPath, '-ac', '1', '-ar', '4000', '-f', 'f32le', '-']);
  const peaks = computePeaks(f32leToSamples(pcm.stdout), bars);

  return {
    outputPath,
    durationMs: out.durationMs,
    peaks,
    trimmedStartMs: Math.round(window.startS * 1000),
    trimmedEndMs: Math.round(Math.max(0, durationS - window.endS) * 1000),
    inputLufs: measured ? Number.parseFloat(measured.input_i) : null,
  };
}

/** Integrated loudness of a file (used by tests and the demo build to verify output). */
export async function measureLufs(path: string): Promise<number | null> {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', path, '-af', 'loudnorm=print_format=json', '-f', 'null', '-']);
  const m = parseLoudnorm(stderr);
  return m ? Number.parseFloat(m.input_i) : null;
}

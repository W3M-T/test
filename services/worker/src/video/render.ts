/**
 * Turn a pod into a vertical share video: the still frame, a waveform that fills in as the
 * audio plays, and burned-in captions, encoded as an H.264/AAC MP4 that social apps accept.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TranscriptSegment } from '@poddn/core';
import { run } from '../audio/ffmpeg';
import { chunkCaptions, toAss } from './captions';
import { fontsDir, type FrameInput, LAYOUT, OUTPUT_SCALE, renderFrames, VIDEO_HEIGHT, VIDEO_WIDTH } from './frame';

export const VIDEO_FPS = 24;

export interface VideoArgsInput {
  base: string;
  played: string;
  audio: string;
  ass: string | null;
  fonts: string;
  out: string;
  durationMs: number;
  /** Audio codec of the input: AAC is copied as-is, anything else re-encoded. */
  copyAudio?: boolean;
}

/** Quote a path for an ffmpeg filter argument. */
function filterPath(p: string): string {
  return `'${p.replace(/\\/g, '\\\\').replace(/'/g, "'\\''").replace(/:/g, '\\:')}'`;
}

/** The ffmpeg argument list (pure, so it can be tested without running ffmpeg). */
export function videoArgs(i: VideoArgsInput): string[] {
  // Waveform position in output pixels (the captions' .ass file scales itself from 1080x1920).
  const wave = Object.fromEntries(
    (['x', 'y', 'w', 'h'] as const).map((k) => [k, Math.round(LAYOUT.wave[k] * OUTPUT_SCALE)]),
  ) as { x: number; y: number; w: number; h: number };
  const d = Math.max(0.5, i.durationMs / 1000).toFixed(3);
  // Both frames are decoded once and repeated in memory (loop filter), not re-read per frame.
  // Converted to yuv420p before looping, so the per-frame work (overlay, captions) never touches RGB.
  const still = (n: number) => `[${n}:v]format=yuv420p,loop=loop=-1:size=1:start=0,setpts=N/${VIDEO_FPS}/TB,trim=duration=${d}`;
  // Wipe: the "played" frame is underneath; a window of the grey "base" frame that starts at the
  // playhead covers everything to its right. Padding lets that window run past the right edge.
  const head = `${wave.x}+${wave.w}*min(t/${d}\\,1)`;
  const graph = [
    `${still(1)}[played]`,
    `${still(0)},pad=iw+${wave.w}:ih:0:0,crop=${wave.w}:${wave.h}:x='${head}':y=${wave.y}[rest]`,
    `[played][rest]overlay=x='${head}':y=${wave.y}:eval=frame:shortest=1:format=yuv420${i.ass ? `,subtitles=${filterPath(i.ass)}:fontsdir=${filterPath(i.fonts)}` : ''},format=yuv420p[v]`,
  ].join(';');
  return [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-i', i.base,
    '-i', i.played,
    '-i', i.audio,
    '-filter_complex', graph,
    '-map', '[v]', '-map', '2:a:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '27',
    '-r', String(VIDEO_FPS), '-g', String(VIDEO_FPS * 2), '-pix_fmt', 'yuv420p',
    ...(i.copyAudio === false ? ['-c:a', 'aac', '-b:a', '128k'] : ['-c:a', 'copy']),
    '-t', d, '-shortest', '-movflags', '+faststart',
    i.out,
  ];
}

export interface RenderInput extends FrameInput {
  audio: Buffer;
  durationMs: number;
  segments: readonly TranscriptSegment[] | null;
  copyAudio?: boolean;
  /** Filled with how long each step took (ms), for the log. */
  timings?: Record<string, number>;
}

/** Render the MP4 and return its bytes. */
export async function renderVideo(input: RenderInput, timeoutMs = 8 * 60_000): Promise<Buffer> {
  const dir = await mkdtemp(join(tmpdir(), 'poddn-video-'));
  try {
    let t = Date.now();
    const lap = (name: string) => { if (input.timings) input.timings[name] = Date.now() - t; t = Date.now(); };
    const frames = await renderFrames(input);
    lap('framesMs');
    const paths = { base: join(dir, 'base.png'), played: join(dir, 'played.png'), audio: join(dir, 'audio.m4a'), ass: join(dir, 'captions.ass'), out: join(dir, 'pod.mp4') };
    const cues = chunkCaptions(input.segments ?? []);
    await Promise.all([
      writeFile(paths.base, frames.base),
      writeFile(paths.played, frames.played),
      writeFile(paths.audio, input.audio),
      cues.length
        ? writeFile(paths.ass, toAss(cues, { width: VIDEO_WIDTH, height: VIDEO_HEIGHT, top: LAYOUT.captionTop, margin: LAYOUT.padX, fontSize: LAYOUT.captionSize, fontName: 'Plus Jakarta Sans' }))
        : Promise.resolve(),
    ]);
    lap('writeMs');
    await run('ffmpeg', videoArgs({ ...paths, ass: cues.length ? paths.ass : null, fonts: fontsDir(), durationMs: input.durationMs, copyAudio: input.copyAudio }), timeoutMs);
    lap('ffmpegMs');
    return await readFile(paths.out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

import { spawn } from 'node:child_process';

export interface RunResult {
  stdout: Buffer;
  stderr: string;
}

export class FfmpegError extends Error {
  constructor(message: string, readonly stderr: string) {
    super(message);
    this.name = 'FfmpegError';
  }
}

/** Run ffmpeg/ffprobe, collecting stdout as a Buffer and stderr as text. */
export function run(bin: 'ffmpeg' | 'ffprobe', args: string[], timeoutMs = 10 * 60_000): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env[`${bin.toUpperCase()}_PATH`] ?? bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new FfmpegError(`${bin} timed out after ${timeoutMs}ms`, err));
    }, timeoutMs);
    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => {
      err += d.toString();
      if (err.length > 200_000) err = err.slice(-100_000); // keep the tail; loudnorm JSON is at the end
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new FfmpegError(`${bin} failed to start: ${e.message}`, err));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout: Buffer.concat(out), stderr: err });
      else reject(new FfmpegError(`${bin} exited with code ${code}: ${err.trim().split('\n').slice(-3).join(' | ')}`, err));
    });
  });
}

export interface ProbeInfo {
  durationMs: number;
  codec: string | null;
  channels: number | null;
  sampleRate: number | null;
  bitRate: number | null;
}

export async function probe(path: string): Promise<ProbeInfo> {
  const { stdout } = await run('ffprobe', [
    '-v', 'error', '-select_streams', 'a:0',
    '-show_entries', 'format=duration,bit_rate:stream=codec_name,channels,sample_rate',
    '-of', 'json', path,
  ]);
  const json = JSON.parse(stdout.toString()) as {
    format?: { duration?: string; bit_rate?: string };
    streams?: { codec_name?: string; channels?: number; sample_rate?: string }[];
  };
  const s = json.streams?.[0];
  const duration = Number.parseFloat(json.format?.duration ?? '0');
  return {
    durationMs: Number.isFinite(duration) ? Math.round(duration * 1000) : 0,
    codec: s?.codec_name ?? null,
    channels: s?.channels ?? null,
    sampleRate: s?.sample_rate ? Number.parseInt(s.sample_rate, 10) : null,
    bitRate: json.format?.bit_rate ? Number.parseInt(json.format.bit_rate, 10) : null,
  };
}

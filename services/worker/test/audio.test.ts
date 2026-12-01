import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { probe, run } from '../src/audio/ffmpeg';
import { computePeaks, f32leToSamples } from '../src/audio/peaks';
import { measureLufs, parseLoudnorm, processAudioFile, silenceWindow, TARGET_LUFS } from '../src/audio/pipeline';
import { makeClip, tempDir } from './helpers';

describe('peaks', () => {
  it('computes normalized RMS bars', () => {
    const s = new Float32Array(6400);
    for (let i = 0; i < s.length; i++) s[i] = (i < 3200 ? 0.1 : 0.5) * Math.sin(i / 3);
    const peaks = computePeaks(s, 64);
    expect(peaks).toHaveLength(64);
    expect(Math.max(...peaks)).toBe(1);
    expect(peaks[0]).toBeCloseTo(0.2, 1);
    expect(peaks.every((p) => p >= 0.06 && p <= 1 && Math.round(p * 100) / 100 === p)).toBe(true);
    expect(computePeaks(new Float32Array(), 4)).toEqual([0.06, 0.06, 0.06, 0.06]);
  });

  it('decodes a generated tone into bars that follow its envelope', async () => {
    const dir = await tempDir();
    const wav = join(dir, 'tone.wav');
    // quiet first half, loud second half
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=440:d=2', '-af', "volume='if(lt(t,1),0.1,0.8)':eval=frame", wav]);
    const pcm = await run('ffmpeg', ['-v', 'error', '-i', wav, '-ac', '1', '-ar', '4000', '-f', 'f32le', '-']);
    const peaks = computePeaks(f32leToSamples(pcm.stdout), 8);
    expect(peaks.slice(4).every((p) => p > 0.9)).toBe(true);
    expect(peaks.slice(0, 4).every((p) => p < 0.25)).toBe(true);
  });
});

describe('pipeline helpers', () => {
  it('parses loudnorm JSON from stderr', () => {
    const stderr = `[Parsed_loudnorm_0 @ 0x1]\n{\n\t"input_i" : "-27.61",\n\t"input_tp" : "-4.47",\n\t"input_lra" : "18.06",\n\t"input_thresh" : "-39.20",\n\t"output_i" : "-16.58",\n\t"target_offset" : "0.58"\n}\n`;
    expect(parseLoudnorm(stderr)?.input_i).toBe('-27.61');
    expect(parseLoudnorm('no json here')).toBeNull();
    expect(parseLoudnorm('{"input_i":"-inf","input_tp":"-inf","input_lra":"0","input_thresh":"-70","target_offset":"0"}')).toBeNull();
  });

  it('trims only leading and trailing silence', () => {
    const stderr = [
      'silence_start: 0', 'silence_end: 1.2 | silence_duration: 1.2',
      'silence_start: 3.0', 'silence_end: 3.6 | silence_duration: 0.6',
      'silence_start: 8.5',
    ].join('\n');
    const w = silenceWindow(stderr, 10);
    expect(w.startS).toBeCloseTo(1.05);
    expect(w.endS).toBeCloseTo(8.65);
    // A mid-clip pause alone is kept.
    expect(silenceWindow('silence_start: 3.0\nsilence_end: 3.6 | silence_duration: 0.6', 10)).toEqual({ startS: 0, endS: 10 });
    // Trailing silence reported with an end at EOF.
    expect(silenceWindow('silence_start: 9.0\nsilence_end: 10 | silence_duration: 1', 10).endS).toBeCloseTo(9.15);
    // Entirely silent: keep everything rather than produce nothing.
    expect(silenceWindow('silence_start: 0\nsilence_end: 10 | silence_duration: 10', 10)).toEqual({ startS: 0, endS: 10 });
  });
});

describe('processAudioFile', () => {
  it('produces mono 44.1k AAC at -16 LUFS with silence trimmed', async () => {
    const dir = await tempDir();
    const input = join(dir, 'in.wav');
    const output = join(dir, 'out.m4a');
    await makeClip(input, { lead: 1.5, body: 5, tail: 2, volumeDb: -14 }); // ≈ -32 dBFS peaks: quiet phone speech
    const r = await processAudioFile(input, output);

    const info = await probe(output);
    expect(info.codec).toBe('aac');
    expect(info.channels).toBe(1);
    expect(info.sampleRate).toBe(44100);
    expect(r.durationMs).toBeGreaterThan(4800);
    expect(r.durationMs).toBeLessThan(5700);
    expect(r.trimmedStartMs).toBeGreaterThan(1000);
    expect(r.trimmedEndMs).toBeGreaterThan(1500);
    expect(r.peaks).toHaveLength(64);
    expect(Math.max(...r.peaks)).toBe(1);
    const lufs = await measureLufs(output);
    expect(lufs).not.toBeNull();
    expect(Math.abs(lufs! - TARGET_LUFS)).toBeLessThanOrEqual(1.5);
    // faststart: the moov atom comes before mdat so playback can start before download ends
    const head = (await readFile(output)).subarray(0, 4096).toString('latin1');
    expect(head.indexOf('moov')).toBeGreaterThan(-1);
  }, 60_000);

  it('rejects files with no audio', async () => {
    const dir = await tempDir();
    const bogus = join(dir, 'bogus.m4a');
    await import('node:fs/promises').then((fs) => fs.writeFile(bogus, 'definitely not audio'));
    await expect(processAudioFile(bogus, join(dir, 'o.m4a'))).rejects.toThrow();
  });
});

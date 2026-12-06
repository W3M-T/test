import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { run } from '../src/audio/ffmpeg';
import { renderVideoJob, type VideoSource, videoPath } from '../src/jobs/renderVideo';
import { createBlurbStore, type JobRow } from '../src/supabase';
import { assText, assTime, chunkCaptions, toAss } from '../src/video/captions';
import { drawableTitle, resampleBars } from '../src/video/frame';
import { renderVideo, videoArgs } from '../src/video/render';
import { fakeSupabase } from './helpers';

const BLURB = '20000000-0000-0000-0000-000000000001';
const job = (over: Partial<JobRow> = {}): JobRow => ({
  id: 7, type: 'render_video', blurb_id: BLURB, payload: {}, status: 'running', attempts: 1, max_attempts: 3, ...over,
});
const source = (over: Partial<VideoSource> = {}): VideoSource => ({
  id: BLURB, eligible: true, key: 'k2', current_key: null, current_path: null, title: 'Bedtime is breaking me', topic: 'venting',
  is_anonymous: false, handle: 'maya.talks', duration_ms: 3000, audio_path: `blurbs/${BLURB}.m4a`, waveform: [0.2, 0.9, 0.5],
  transcript_segments: [{ start: 0, end: 2500, text: 'Does anyone else find bedtime the hardest part?' }], ...over,
});

describe('captions', () => {
  it('splits long segments into short cues with proportional timing', () => {
    const cues = chunkCaptions([{ start: 1000, end: 7000, text: 'So last night my toddler refused to go to bed again and I just sat on the floor' }], { maxChars: 30 });
    expect(cues.map((c) => c.text)).toEqual(['So last night my toddler', 'refused to go to bed again and', 'I just sat on the floor']);
    expect(cues.every((c) => c.text.length <= 30)).toBe(true);
    expect(cues[0]!.start).toBe(1000);
    expect(cues.at(-1)!.end).toBe(7000);
    for (let i = 1; i < cues.length; i++) expect(cues[i]!.start).toBe(cues[i - 1]!.end);
  });

  it('never overlaps, holds very short cues into silence, drops empty text', () => {
    const cues = chunkCaptions([
      { start: 0, end: 200, text: 'Hi.' },
      { start: 2000, end: 2100, text: '   ' },
      { start: 2000, end: 4000, text: 'Second' },
      { start: 3000, end: 5000, text: 'Overlapping' },
    ]);
    expect(cues.map((c) => [c.start, c.end, c.text])).toEqual([[0, 700, 'Hi.'], [2000, 3000, 'Second'], [3000, 5000, 'Overlapping']]);
  });

  it('writes valid ASS with escaped text', () => {
    expect(assTime(0)).toBe('0:00:00.00');
    expect(assTime(61_234)).toBe('0:01:01.23');
    expect(assTime(3_600_000)).toBe('1:00:00.00');
    expect(assText('a {\\b1} b\\Nc\nd')).toBe('a (⧵b1) b⧵Nc d');
    const ass = toAss([{ start: 0, end: 1500, text: 'Hello {there}' }], { width: 1080, height: 1920, top: 1250, margin: 84, fontSize: 72, fontName: 'Plus Jakarta Sans' });
    expect(ass).toContain('PlayResX: 1080');
    expect(ass).toContain('Style: Caption,Plus Jakarta Sans,72,');
    expect(ass).toContain('Dialogue: 0,0:00:00.00,0:00:01.50,Caption,,0,0,0,,Hello (there)');
  });
});

describe('frame helpers', () => {
  it('resamples peaks to the bar count with a visible floor', () => {
    expect(resampleBars([0, 1, 0.5, 0.25], 2)).toEqual([1, 0.5]);
    expect(resampleBars([0], 3)).toEqual([0.08, 0.08, 0.08]);
    expect(resampleBars([], 4)).toHaveLength(4);
  });
  it('drops emoji the font cannot draw', () => {
    expect(drawableTitle('First steps 👣🎉 today ❤️')).toBe('First steps today');
  });
});

describe('ffmpeg arguments', () => {
  it('wipes the waveform with the playhead, burns captions, copies AAC, streams from the start', () => {
    const args = videoArgs({ base: '/t/base.png', played: '/t/played.png', audio: '/t/a.m4a', ass: '/t/c.ass', fonts: '/f', out: '/t/o.mp4', durationMs: 48_000 });
    const graph = args[args.indexOf('-filter_complex') + 1]!;
    expect(graph).toContain("x='56+608*min(t/48.000\\,1)'"); // 720x1280 output
    expect(graph).toContain('crop=608:112:');
    expect(graph).toContain("subtitles='/t/c.ass':fontsdir='/f'");
    expect(graph).toContain('format=yuv420p,loop=loop=-1:size=1:start=0');
    expect(args.join(' ')).toContain('-c:v libx264');
    expect(args.join(' ')).toContain('-c:a copy');
    expect(args.join(' ')).toContain('-movflags +faststart');
    expect(args.at(-1)).toBe('/t/o.mp4');
  });
  it('leaves captions out when there is no transcript, and can re-encode audio', () => {
    const args = videoArgs({ base: 'b', played: 'p', audio: 'a', ass: null, fonts: '/f', out: 'o', durationMs: 1000, copyAudio: false });
    expect(args[args.indexOf('-filter_complex') + 1]).not.toContain('subtitles');
    expect(args.join(' ')).toContain('-c:a aac -b:a 128k');
  });
});

describe('render_video job', () => {
  const audioFile = { [`audio/blurbs/${BLURB}.m4a`]: Buffer.from('aac') };
  const fakeRender = async () => Buffer.from('mp4');

  it('renders, stores under the pod id (never the author), and removes older versions', async () => {
    let finished: Record<string, unknown> | null = null;
    let rendered: Record<string, unknown> | null = null;
    const fake = fakeSupabase({
      files: { ...audioFile, [`videos/blurbs/${BLURB}/k1.mp4`]: Buffer.from('old') },
      rpc: { video_source: () => source(), finish_video: (a) => { finished = a; return true; } },
    });
    const out = await renderVideoJob(job(), { store: createBlurbStore(fake.db), render: async (input) => { rendered = input as never; return fakeRender(); } });
    expect(out).toBe('rendered');
    expect(rendered).toMatchObject({ who: '@maya.talks', category: 'Venting', duration: '0:03', title: 'Bedtime is breaking me', durationMs: 3000 });
    const path = videoPath(BLURB, 'k2');
    expect(path).toBe(`blurbs/${BLURB}/k2.mp4`);
    expect(fake.files.get(`videos/${path}`)?.toString()).toBe('mp4');
    expect(fake.files.has(`videos/blurbs/${BLURB}/k1.mp4`)).toBe(false);
    expect(finished).toEqual({ p_id: BLURB, p_key: 'k2', p_path: path, p_url: `https://cdn.test/storage/v1/object/public/videos/${path}` });
  });

  it('anonymous pods say "Anonymous"', async () => {
    let who = '';
    const fake = fakeSupabase({ files: audioFile, rpc: { video_source: () => source({ is_anonymous: true, handle: null }), finish_video: () => true } });
    await renderVideoJob(job(), { store: createBlurbStore(fake.db), render: async (i) => { who = i.who; return fakeRender(); } });
    expect(who).toBe('Anonymous');
  });

  it('skips pods that are not public, and videos that are already current', async () => {
    let renders = 0;
    const render = async () => { renders++; return fakeRender(); };
    const hidden = fakeSupabase({ rpc: { video_source: () => source({ eligible: false }) } });
    expect(await renderVideoJob(job(), { store: createBlurbStore(hidden.db), render })).toBe('skipped');
    const gone = fakeSupabase({ rpc: { video_source: () => null } });
    expect(await renderVideoJob(job(), { store: createBlurbStore(gone.db), render })).toBe('skipped');
    const current = fakeSupabase({ rpc: { video_source: () => source({ current_key: 'k2', current_path: videoPath(BLURB, 'k2') }) } });
    expect(await renderVideoJob(job(), { store: createBlurbStore(current.db), render })).toBe('current');
    expect(renders).toBe(0);
  });

  it('discards the upload if the pod changed or was removed while rendering', async () => {
    const fake = fakeSupabase({
      files: { ...audioFile, [`videos/blurbs/${BLURB}/k1.mp4`]: Buffer.from('old') },
      rpc: { video_source: () => source(), finish_video: () => false },
    });
    expect(await renderVideoJob(job(), { store: createBlurbStore(fake.db), render: fakeRender })).toBe('discarded');
    expect([...fake.files.keys()].filter((k) => k.startsWith('videos/'))).toEqual([]);
  });
});

describe('renderVideo (real ffmpeg)', () => {
  it('makes a 720x1280 H.264/AAC MP4 as long as the pod, with captions', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'poddn-video-test-'));
    const audioPath = join(dir, 'a.m4a');
    await run('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=220:r=48000:d=2.5', '-ac', '1', '-c:a', 'aac', '-b:a', '64k', audioPath]);
    const mp4 = await renderVideo({
      title: 'Bedtime is breaking me 😩', who: '@maya.talks', category: 'Venting', hue: 345, duration: '0:03', waveform: [0.1, 0.8, 0.4, 1],
      audio: await readFile(audioPath), durationMs: 2500, segments: [{ start: 0, end: 2400, text: 'Does anyone else find bedtime the hardest part?' }],
    });
    const out = join(dir, 'o.mp4');
    await writeFile(out, mp4);
    const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,width,height,pix_fmt:format=duration', '-of', 'json', out]);
    const info = JSON.parse(stdout.toString()) as { streams: Record<string, unknown>[]; format: { duration: string } };
    expect(info.streams.find((s) => s.codec_type === 'video')).toMatchObject({ codec_name: 'h264', width: 720, height: 1280, pix_fmt: 'yuv420p' });
    expect(info.streams.find((s) => s.codec_type === 'audio')).toMatchObject({ codec_name: 'aac' });
    expect(Math.abs(Number(info.format.duration) - 2.5)).toBeLessThan(0.15);
    // faststart: the moov atom comes before the media data, so it plays while downloading.
    expect(mp4.indexOf('moov')).toBeLessThan(mp4.indexOf('mdat'));
  }, 60_000);
});

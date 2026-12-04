/**
 * Generates the demo blurbs' audio: OpenAI TTS → the real Poddn pipeline (trim, −16 LUFS,
 * mono AAC) → whisper word timings aligned to the script. Writes:
 *   apps/mobile/assets/demo/NN.m4a, apps/web/public/demo/NN.m4a,
 *   packages/core/src/demo-media.json   (durations, waveforms, caption segments)
 *
 *   OPENAI_API_KEY=... npm run demo:audio -w @poddn/worker [-- --only 01,02] [-- --force]
 *
 * TTS output is cached in services/worker/tmp/demo-cache, so re-runs only re-process.
 * Every TTS voice is synthetic; none are real people. Seeds marked `recorded` are real
 * recordings and are skipped.
 */
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import OpenAI from 'openai';
import { DEMO_BLURB_SEEDS, DEMO_PROFILE_SEEDS, demoAudioKey, type DemoMediaEntry } from '@poddn/core/demo';
import { createOpenAITranscriber } from '../src/ai/transcribe';
import { measureLufs, processAudioFile } from '../src/audio/pipeline';
import { repoRoot } from './paths';

const args = process.argv.slice(2);
const force = args.includes('--force');
const onlyArg = args.find((a) => a.startsWith('--only'));
const only = onlyArg ? new Set((onlyArg.split('=')[1] ?? args[args.indexOf(onlyArg) + 1] ?? '').split(',')) : null;

const ROOT = repoRoot();
const CACHE = join(ROOT, 'services/worker/tmp/demo-cache');
const MOBILE = join(ROOT, 'apps/mobile/assets/demo');
const WEB = join(ROOT, 'apps/web/public/demo');
const MEDIA_JSON = join(ROOT, 'packages/core/src/demo-media.json');
const TTS_MODEL = process.env.TTS_MODEL ?? 'gpt-4o-mini-tts';
const DEMO_BITRATE = process.env.DEMO_BITRATE ?? '48k';

async function main() {
  const openai = new OpenAI();
  const transcriber = createOpenAITranscriber(openai, 'whisper-1');
  await Promise.all([CACHE, MOBILE, WEB].map((d) => mkdir(d, { recursive: true })));
  const existing: Record<string, DemoMediaEntry> = existsSync(MEDIA_JSON)
    ? JSON.parse(await import('node:fs/promises').then((fs) => fs.readFile(MEDIA_JSON, 'utf8')))
    : {};
  const media: Record<string, DemoMediaEntry> = { ...existing };
  const seeds = DEMO_BLURB_SEEDS.filter((s) => !s.recorded && (!only || only.has(demoAudioKey(s.id).slice(5, 7))));

  const queue = [...seeds];
  const report: { key: string; ms: number; kb: number; lufs: number | null; segments: number }[] = [];
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let seed = queue.shift(); seed; seed = queue.shift()) {
      const profile = DEMO_PROFILE_SEEDS.find((p) => p.handle === seed.author);
      if (!profile) throw new Error(`no profile for ${seed.author}`);
      const nn = demoAudioKey(seed.id).slice(5, 7);
      const wav = join(CACHE, `${nn}.wav`);
      if (force || !existsSync(wav)) {
        const res = await openai.audio.speech.create({
          model: TTS_MODEL,
          voice: profile.tts_voice,
          input: seed.spoken ?? seed.script,
          instructions: `${profile.tts_style} This is a spontaneous voice note posted to a social app, not a polished read.`,
          response_format: 'wav',
        });
        await writeFile(wav, Buffer.from(await res.arrayBuffer()));
      }
      const out = join(CACHE, `${nn}.m4a`);
      const audio = await processAudioFile(wav, out, { bitrate: DEMO_BITRATE });
      const t = await transcriber.transcribe(out, audio.durationMs, { alignTo: seed.script });
      media[seed.id] = { duration_ms: audio.durationMs, waveform: audio.peaks, transcript_segments: t.segments };
      await copyFile(out, join(MOBILE, `${nn}.m4a`));
      await copyFile(out, join(WEB, `${nn}.m4a`));
      const kb = Math.round((await stat(out)).size / 1024);
      report.push({ key: nn, ms: audio.durationMs, kb, lufs: await measureLufs(out), segments: t.segments.length });
      console.log(`✓ ${nn} ${seed.author.padEnd(14)} ${(audio.durationMs / 1000).toFixed(1)}s ${kb}KB ${t.segments.length} captions`);
    }
  }));

  const sorted = Object.fromEntries(Object.entries(media).sort(([a], [b]) => a.localeCompare(b)));
  await writeFile(MEDIA_JSON, `${JSON.stringify(sorted, null, 1)}\n`);
  report.sort((a, b) => a.key.localeCompare(b.key));
  const total = report.reduce((a, r) => a + r.kb, 0);
  console.log(`\n${report.length} clips, ${total} KB per app, loudness ${report.map((r) => r.lufs?.toFixed(1)).join(' ')} LUFS`);
  console.log(`wrote ${MEDIA_JSON}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

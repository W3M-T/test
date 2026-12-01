/**
 * Poddn worker (Railway). One long-running process:
 *   - claims jobs from Postgres and runs the audio pipeline,
 *   - refreshes ranking scores every SCORE_INTERVAL_MS,
 *   - optionally sends push notifications,
 *   - serves /health.
 */
import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import { createClaudeEnricher, heuristicEnricher } from './ai/enrich';
import { createOpenAIModerator } from './ai/moderate';
import { createOpenAITranscriber } from './ai/transcribe';
import { loadConfig } from './config';
import { startHealthServer } from './health';
import { deleteAudioJob } from './jobs/deleteAudio';
import { processAudioJob } from './jobs/processAudio';
import { JobRunner } from './jobs/runner';
import { createLogger, errorMessage } from './log';
import { startPushSender } from './push';
import { startScoring } from './scoring';
import { createBlurbStore, createJobQueue, createServiceClient } from './supabase';

async function main() {
  const log = createLogger({ service: 'poddn-worker' });
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    log.error(errorMessage(err));
    process.exit(1);
  }

  const db = createServiceClient(config.supabaseUrl, config.supabaseServiceRoleKey);
  const store = createBlurbStore(db);
  const openai = config.openaiApiKey ? new OpenAI({ apiKey: config.openaiApiKey }) : null;
  const transcriber = openai ? createOpenAITranscriber(openai, config.transcribeModel) : null;
  const moderator = openai ? createOpenAIModerator(openai, config.moderationModel) : null;
  const enricher = config.anthropicApiKey
    ? createClaudeEnricher(new Anthropic({ apiKey: config.anthropicApiKey }), config.claudeModel, log.child({ component: 'enrich' }))
    : heuristicEnricher();
  if (!openai) log.warn('OPENAI_API_KEY not set: blurbs will publish without transcripts or moderation');
  if (!config.anthropicApiKey) log.info('ANTHROPIC_API_KEY not set: using heuristic titles/topics');

  const runner = new JobRunner({
    queue: createJobQueue(db),
    workerId: config.workerId,
    concurrency: config.concurrency,
    pollIntervalMs: config.pollIntervalMs,
    log,
    handlers: {
      process_audio: (job) => processAudioJob(job, { store, transcriber, moderator, enricher, log, bitrate: config.audioBitrate }),
      delete_audio: (job) => deleteAudioJob(job, { store, log }),
    },
  });
  const scoring = startScoring(db, config.scoreIntervalMs, log.child({ component: 'scoring' }));
  const push = config.pushEnabled
    ? startPushSender(db, { intervalMs: config.pushIntervalMs, accessToken: config.expoAccessToken, log: log.child({ component: 'push' }) })
    : null;

  const server = await startHealthServer(config.port, () => ({
    worker_id: config.workerId,
    jobs: runner.status,
    scoring: scoring.status,
    transcription: !!transcriber,
    moderation: !!moderator,
    enrichment: config.anthropicApiKey ? 'claude' : 'heuristic',
    push: !!push,
  }));
  log.info('health server listening', { port: config.port });
  runner.start();

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log.info('shutting down', { signal });
    const force = setTimeout(() => {
      log.error('shutdown timed out; exiting');
      process.exit(1);
    }, 90_000);
    force.unref();
    await Promise.allSettled([runner.stop(), scoring.stop(), push?.stop()]);
    server.close();
    log.info('bye');
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  process.stderr.write(`fatal: ${errorMessage(err)}\n`);
  process.exit(1);
});

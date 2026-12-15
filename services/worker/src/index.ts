/**
 * Poddn worker (Railway). One long-running process:
 *   - claims jobs from Postgres: the audio pipeline (moderation fails closed), comment/profile
 *     screening, quarantine/publish moves, blurb + account deletion,
 *   - refreshes ranking scores every SCORE_INTERVAL_MS (leader-only via an advisory lock),
 *   - optionally sends push notifications (claim-based, safe with replicas),
 *   - serves /health.
 */
import OpenAI from 'openai';
import { createBudget } from './ai/budget';
import { createOpenAIEnricher, heuristicEnricher } from './ai/enrich';
import { createOpenAIModerator } from './ai/moderate';
import { createOpenAITranscriber } from './ai/transcribe';
import { loadConfig } from './config';
import { startHealthServer } from './health';
import { deleteAccountJob } from './jobs/deleteAccount';
import { deleteAudioJob } from './jobs/deleteAudio';
import { splitLanes } from './jobs/lanes';
import { moderateCommentJob, moderateProfileJob } from './jobs/moderateText';
import { publishAudioJob, quarantineAudioJob } from './jobs/moveAudio';
import { processAudioJob } from './jobs/processAudio';
import { renderVideoJob } from './jobs/renderVideo';
import { wwtbChatLinkJob, wwtbChatSummaryJob } from './jobs/wwtbChat';
import { wwtbEmailBoardJob, wwtbEmailChatJob, wwtbNotifyJob } from './jobs/wwtbNotify';
import { wwtbSummaryJob } from './jobs/wwtbSummary';
import { JobRunner } from './jobs/runner';
import { createLogger, errorMessage } from './log';
import { startPushSender } from './push';
import { createPoddnRelayMailer, poddnRelayToken, startEmailDigests } from './email/digest';
import { startScoring } from './scoring';
import { initErrorReporter } from './sentry';
import { createBlurbStore, createJobQueue, createServiceClient } from './supabase';
import { createOpenAIChatSummarizer } from './wwtb/chat';
import { checkRelay, createExpoAppSender, createRelayMailer, createResendMailer, createWebPushSender, relayToken } from './wwtb/notify';
import { createOpenAISummarizer } from './wwtb/summarize';

async function main() {
  const log = createLogger({ service: 'poddn-worker' });
  let config;
  try {
    config = loadConfig();
  } catch (err) {
    log.error(errorMessage(err));
    process.exit(1);
  }

  const reporter = await initErrorReporter(config.sentryDsn, { release: process.env.RAILWAY_GIT_COMMIT_SHA, log });
  process.on('unhandledRejection', (err) => {
    log.error('unhandled rejection', { error: errorMessage(err) });
    reporter.capture(err, { where: 'unhandledRejection' });
  });

  const db = createServiceClient(config.supabaseUrl, config.supabaseServiceRoleKey);
  const store = createBlurbStore(db);
  const budget = createBudget((name, args) => store.rpc(name, args), config.aiDailyBudgetUsd, { log: log.child({ component: 'budget' }) });
  const openai = config.openaiApiKey ? new OpenAI({ apiKey: config.openaiApiKey }) : null;
  const transcriber = openai ? createOpenAITranscriber(openai, config.transcribeModel) : null;
  const moderator = openai ? createOpenAIModerator(openai, config.moderationModel) : null;
  const enricher = openai ? createOpenAIEnricher(openai, config.enrichModel, log.child({ component: 'enrich' })) : heuristicEnricher();
  // WWTB team board: topic summaries on the same key (no key: summaries show as unavailable).
  const summarizer = openai ? createOpenAISummarizer(openai, config.wwtbSummaryModel) : null;
  const chatSummarizer = openai ? createOpenAIChatSummarizer(openai, config.wwtbSummaryModel) : null;
  // WWTB notifications: push needs the VAPID key pair, email a Resend key. Without them the jobs finish quietly.
  const pushSender = config.vapidPublicKey && config.vapidPrivateKey
    ? createWebPushSender({ publicKey: config.vapidPublicKey, privateKey: config.vapidPrivateKey, subject: config.vapidSubject })
    : null;
  // WWTB on team members' phones, through the Poddn app: the same Expo push as Poddn's own (PUSH_ENABLED).
  const wwtbApps = config.pushEnabled ? createExpoAppSender(config.expoAccessToken) : null;
  // WWTB email: the worker's own Resend key if it has one, else the web app's relay (which has the site's key).
  const mailer = config.resendApiKey
    ? createResendMailer(config.resendApiKey, config.wwtbEmailFrom, `${config.wwtbUrl}/settings`)
    : config.wwtbEmailRelayUrl
      ? createRelayMailer(config.wwtbEmailRelayUrl, relayToken(config.supabaseServiceRoleKey))
      : null;
  const wwtbLog = log.child({ component: 'wwtb' });
  if (!config.resendApiKey && config.wwtbEmailRelayUrl) {
    const relayUrl = config.wwtbEmailRelayUrl;
    void checkRelay(relayUrl, relayToken(config.supabaseServiceRoleKey)).then((r) => {
      if (r === 'ok') wwtbLog.info('wwtb email relay ok', { url: relayUrl });
      else wwtbLog.warn('wwtb email relay not usable: WWTB email will fail', { url: relayUrl, result: r });
    });
  }
  if (!openai) {
    log.warn('OPENAI_API_KEY not set: moderation is unavailable, so every new blurb is HELD for human review (fail closed)');
  }
  if (openai) {
    // Say at boot whether this key can use the title model, instead of finding out on the first pod.
    void openai.models.retrieve(config.enrichModel).then(
      () => log.info('title model available', { model: config.enrichModel }),
      (err) => log.warn('title model unavailable: titles fall back to heuristics', {
        model: config.enrichModel,
        status: err instanceof OpenAI.APIError ? err.status : null,
        error: errorMessage(err),
      }),
    );
  }

  const lanes = splitLanes({
    process_audio: (job) => processAudioJob(job, { store, transcriber, moderator, enricher, budget, log, bitrate: config.audioBitrate }),
    moderate_comment: (job) => moderateCommentJob(job, { store, moderator, budget, log }),
    moderate_profile: (job) => moderateProfileJob(job, { store, moderator, budget, log }),
    quarantine_audio: (job) => quarantineAudioJob(job, { store, log }),
    publish_audio: (job) => publishAudioJob(job, { store, log }),
    delete_audio: (job) => deleteAudioJob(job, { store, log }),
    delete_account: (job) => deleteAccountJob(job, { store, log }),
    render_video: (job) => renderVideoJob(job, { store, log }),
    wwtb_summary: (job) => wwtbSummaryJob(job, { store, summarizer, budget, log: log.child({ component: 'wwtb' }) }),
    wwtb_chat_link: (job) => wwtbChatLinkJob(job, { store, log: log.child({ component: 'wwtb' }) }),
    wwtb_chat_summary: (job) => wwtbChatSummaryJob(job, { store, summarizer: chatSummarizer, budget }),
    wwtb_notify: (job) => wwtbNotifyJob(job, { store, sender: pushSender, apps: wwtbApps, log: wwtbLog }),
    wwtb_email_chat: (job) => wwtbEmailChatJob(job, { store, mailer, site: config.wwtbUrl, log: wwtbLog }),
    wwtb_email_board: (job) => wwtbEmailBoardJob(job, { store, mailer, site: config.wwtbUrl, log: wwtbLog }),
  });
  const queue = createJobQueue(db);
  const onError = (err: unknown, context: Record<string, unknown>) => reporter.capture(err, context);
  const lane = (name: keyof typeof lanes, concurrency: number) =>
    new JobRunner({ queue, workerId: config.workerId, lane: name, concurrency, pollIntervalMs: config.pollIntervalMs, log, onError, handlers: lanes[name] });
  // New pods never wait behind share-video renders: each lane has its own slots.
  const podRunner = lane('pods', config.concurrency);
  const videoRunner = lane('video', config.renderConcurrency);
  const scoring = startScoring(db, config.scoreIntervalMs, log.child({ component: 'scoring' }));
  // Poddn push: the phone app (Expo) and browsers on poddn.com (Web Push, same VAPID keys as WWTB).
  const push = config.pushEnabled
    ? startPushSender(db, { intervalMs: config.pushIntervalMs, accessToken: config.expoAccessToken, web: pushSender, log: log.child({ component: 'push' }) })
    : null;
  // Poddn email digests, through the web app's relay. Nothing is claimed until the relay accepts us.
  const emailLog = log.child({ component: 'email' });
  let relayReady = false;
  let relayLastCheck = 0;
  const digests = config.emailRelayUrl
    ? startEmailDigests(db, {
        mailer: createPoddnRelayMailer(config.emailRelayUrl, poddnRelayToken(config.supabaseServiceRoleKey)),
        site: config.siteUrl,
        serviceRoleKey: config.supabaseServiceRoleKey,
        intervalMs: config.emailDigestIntervalMs,
        log: emailLog,
        ready: async () => {
          if (relayReady) return true;
          if (Date.now() - relayLastCheck < 15 * 60_000) return false;
          relayLastCheck = Date.now();
          const r = await checkRelay(config.emailRelayUrl!, poddnRelayToken(config.supabaseServiceRoleKey));
          relayReady = r === 'ok';
          if (relayReady) emailLog.info('email relay ok', { url: config.emailRelayUrl });
          else emailLog.warn('email relay not usable: email digests wait', { url: config.emailRelayUrl, result: r });
          return relayReady;
        },
      })
    : null;

  const server = await startHealthServer(config.port, () => ({
    worker_id: config.workerId,
    jobs: podRunner.status,
    video_jobs: videoRunner.status,
    scoring: scoring.status,
    transcription: !!transcriber,
    moderation: moderator ? 'openai' : 'unavailable (holding all blurbs)',
    enrichment: openai ? `openai (${config.enrichModel})` : 'heuristic',
    ai_daily_budget_usd: config.aiDailyBudgetUsd,
    push: !!push,
    browser_push: !!push && !!pushSender,
    email_digests: digests ? (relayReady ? 'relay' : 'waiting for relay') : false,
    wwtb_push: !!pushSender,
    wwtb_email: config.resendApiKey ? 'direct' : mailer ? 'relay' : false,
    sentry: !!config.sentryDsn,
  }));
  log.info('health server listening', { port: config.port });
  podRunner.start();
  videoRunner.start();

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
    await Promise.allSettled([podRunner.stop(), videoRunner.stop(), scoring.stop(), push?.stop(), digests?.stop()]);
    await reporter.flush();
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

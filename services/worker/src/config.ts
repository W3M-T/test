import { hostname } from 'node:os';
import { DEFAULT_ENRICH_MODEL } from './ai/enrich';

export interface WorkerConfig {
  supabaseUrl: string;
  supabaseServiceRoleKey: string;
  openaiApiKey: string | null;
  /** Titles + topics (OpenAI Responses API, same key). */
  enrichModel: string;
  /** WWTB topic summaries (same key). Defaults to the title model. */
  wwtbSummaryModel: string;
  transcribeModel: string;
  moderationModel: string;
  /** Jobs at once in the pods lane (new pods, moderation, deletions): mostly waiting on OpenAI. */
  concurrency: number;
  /** Share video renders at once (CPU-heavy), in their own lane. */
  renderConcurrency: number;
  pollIntervalMs: number;
  scoreIntervalMs: number;
  pushEnabled: boolean;
  pushIntervalMs: number;
  expoAccessToken: string | null;
  port: number;
  workerId: string;
  audioBitrate: string;
  /** Estimated USD per day of OpenAI spend; 0 = no cap. */
  aiDailyBudgetUsd: number;
  sentryDsn: string | null;
  /** WWTB web push (VAPID). Both keys or no push. */
  vapidPublicKey: string | null;
  vapidPrivateKey: string | null;
  vapidSubject: string;
  /** WWTB email (Resend). No key, no email. */
  resendApiKey: string | null;
  wwtbEmailFrom: string;
  /** Without RESEND_API_KEY, WWTB email goes through the web app's relay, which has the key. 'off' disables it. */
  wwtbEmailRelayUrl: string | null;
  /** Where WWTB lives, for links in emails. */
  wwtbUrl: string;
  /** The Poddn website, for links in emails. */
  siteUrl: string;
  /** Poddn email digests go through the web app's relay (it has the Resend key). 'off' disables them. */
  emailRelayUrl: string | null;
  emailDigestIntervalMs: number;
}

function int(name: string, fallback: number, min = 0): number {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n) || n < min) throw new Error(`${name} must be an integer >= ${min} (got "${raw}")`);
  return n;
}

function num(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw == null || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) throw new Error(`${name} must be a number >= 0 (got "${raw}")`);
  return n;
}

function opt(name: string): string | null {
  const v = process.env[name]?.trim();
  return v ? v : null;
}

function relayUrl(v: string | null): string | null {
  if (v?.toLowerCase() === 'off') return null;
  return v ?? 'https://www.poddn.com/api/wwtb/email';
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const missing = ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'].filter((k) => !env[k]?.trim());
  if (missing.length) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}. See services/worker/.env.example`);
  }
  const siteUrl = (opt('SITE_URL') ?? 'https://www.poddn.com').replace(/\/+$/, '');
  return {
    supabaseUrl: env.SUPABASE_URL!.trim(),
    supabaseServiceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
    openaiApiKey: opt('OPENAI_API_KEY'),
    enrichModel: opt('ENRICH_MODEL') ?? DEFAULT_ENRICH_MODEL,
    wwtbSummaryModel: opt('WWTB_SUMMARY_MODEL') ?? opt('ENRICH_MODEL') ?? DEFAULT_ENRICH_MODEL,
    transcribeModel: opt('TRANSCRIBE_MODEL') ?? 'whisper-1',
    moderationModel: opt('MODERATION_MODEL') ?? 'omni-moderation-latest',
    concurrency: int('WORKER_CONCURRENCY', 8, 1),
    renderConcurrency: int('RENDER_CONCURRENCY', 2, 1),
    pollIntervalMs: int('POLL_INTERVAL_MS', 2000, 100),
    scoreIntervalMs: int('SCORE_INTERVAL_MS', 300_000, 10_000),
    pushEnabled: (env.PUSH_ENABLED ?? '').toLowerCase() === 'true',
    pushIntervalMs: int('PUSH_INTERVAL_MS', 15_000, 1000),
    expoAccessToken: opt('EXPO_ACCESS_TOKEN'),
    port: int('PORT', 8080, 1),
    workerId: opt('WORKER_ID') ?? `${opt('RAILWAY_REPLICA_ID') ?? hostname()}-${process.pid}`,
    audioBitrate: opt('AUDIO_BITRATE') ?? '64k',
    aiDailyBudgetUsd: num('AI_DAILY_BUDGET_USD', 25),
    sentryDsn: opt('SENTRY_DSN'),
    vapidPublicKey: opt('VAPID_PUBLIC_KEY'),
    vapidPrivateKey: opt('VAPID_PRIVATE_KEY'),
    vapidSubject: opt('VAPID_SUBJECT') ?? 'https://wwtb.poddn.com',
    resendApiKey: opt('RESEND_API_KEY'),
    wwtbEmailFrom: opt('WWTB_EMAIL_FROM') ?? 'WWTB <wwtb@poddn.com>',
    wwtbEmailRelayUrl: relayUrl(opt('WWTB_EMAIL_RELAY_URL')),
    wwtbUrl: (opt('WWTB_URL') ?? 'https://wwtb.poddn.com').replace(/\/+$/, ''),
    siteUrl,
    emailRelayUrl: opt('EMAIL_RELAY_URL')?.toLowerCase() === 'off' ? null : (opt('EMAIL_RELAY_URL') ?? `${siteUrl}/api/email/relay`),
    emailDigestIntervalMs: int('EMAIL_DIGEST_INTERVAL_MS', 300_000, 10_000),
  };
}

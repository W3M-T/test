/**
 * Daily AI spend cap (AI_DAILY_BUDGET_USD). Every paid call is recorded in `ai_usage`
 * (record_ai_usage RPC); once today's estimated spend reaches the cap, the pipeline stops calling
 * paid APIs and holds new blurbs for human review instead of publishing them unscreened.
 */
import { errorMessage, type Logger, silentLogger } from '../log';

/** Rough list prices used for the estimate (USD). Tune in one place. */
export const PRICES = {
  whisperPerMinute: 0.006,
  moderationPerCall: 0,
  /** One title/topic call: a short transcript in, ~50 tokens out (estimate). */
  enrichPerCall: 0.002,
} as const;

export interface Budget {
  /** True while today's estimated spend is under the cap. */
  allow(): Promise<boolean>;
  record(provider: 'openai', kind: string, units: number, costUsd: number): Promise<void>;
}

type Rpc = <T>(name: string, args?: Record<string, unknown>) => Promise<T>;

export function createBudget(rpc: Rpc, dailyLimitUsd: number, opts: { log?: Logger; cacheMs?: number } = {}): Budget {
  const log = opts.log ?? silentLogger;
  const cacheMs = opts.cacheMs ?? 60_000;
  let cached: { at: number; spend: number } | null = null;
  let warned = false;

  return {
    async allow() {
      if (dailyLimitUsd <= 0) return true; // 0 = unlimited
      if (!cached || Date.now() - cached.at > cacheMs) {
        try {
          const spend = Number(await rpc<number | string>('ai_spend_today'));
          cached = { at: Date.now(), spend: Number.isFinite(spend) ? spend : 0 };
        } catch (err) {
          // If we can't read the meter, be conservative only after we've seen it work once.
          log.warn('could not read AI spend', { error: errorMessage(err) });
          return cached ? cached.spend < dailyLimitUsd : true;
        }
      }
      const ok = cached.spend < dailyLimitUsd;
      if (!ok && !warned) {
        warned = true;
        log.error('AI daily budget reached: holding new blurbs for review', { spend_usd: cached.spend, limit_usd: dailyLimitUsd });
      }
      if (ok) warned = false;
      return ok;
    },
    async record(provider, kind, units, costUsd) {
      if (cached) cached = { ...cached, spend: cached.spend + costUsd };
      try {
        await rpc('record_ai_usage', { p_provider: provider, p_kind: kind, p_units: units, p_cost_usd: costUsd });
      } catch (err) {
        log.warn('could not record AI usage', { error: errorMessage(err) });
      }
    },
  };
}

/** No cap (tests, local dev). */
export const unlimitedBudget: Budget = {
  async allow() { return true; },
  async record() {},
};

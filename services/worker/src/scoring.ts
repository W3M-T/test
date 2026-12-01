import { errorMessage, type Logger, silentLogger } from './log';
import type { Db } from './supabase';

export interface ScoringStatus {
  last_refresh_at: string | null;
  last_refreshed_rows: number | null;
  last_error: string | null;
  skipped?: number;
}

/** Periodically recompute quality/score/tier/trending (refresh_blurb_scores()). */
export function startScoring(db: Db, intervalMs: number, log: Logger = silentLogger) {
  const status: ScoringStatus = { last_refresh_at: null, last_refreshed_rows: null, last_error: null };
  let timer: NodeJS.Timeout | null = null;
  let running: Promise<void> | null = null;
  let stopped = false;

  const refresh = async () => {
    const started = Date.now();
    try {
      const { data, error } = await db.rpc('refresh_blurb_scores');
      if (error) throw new Error(error.message);
      status.last_error = null;
      // -1: another replica holds the advisory lock and is refreshing right now (B11).
      if (data === -1) {
        status.skipped = (status.skipped ?? 0) + 1;
        log.debug('score refresh skipped: another replica is refreshing');
        return;
      }
      status.last_refresh_at = new Date().toISOString();
      status.last_refreshed_rows = typeof data === 'number' ? data : null;
      log.info('scores refreshed', { rows: status.last_refreshed_rows, ms: Date.now() - started });
    } catch (err) {
      status.last_error = errorMessage(err);
      log.warn('score refresh failed', { error: status.last_error });
    }
  };
  const schedule = (ms: number) => {
    if (stopped) return;
    timer = setTimeout(() => {
      running = refresh().finally(() => {
        running = null;
        schedule(intervalMs);
      });
    }, ms);
  };
  schedule(Math.min(10_000, intervalMs));

  return {
    status,
    refresh,
    async stop() {
      stopped = true;
      if (timer) clearTimeout(timer);
      await running;
    },
  };
}

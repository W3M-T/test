import { errorMessage, type Logger, silentLogger } from '../log';
import type { JobQueue, JobRow } from '../supabase';

export type JobHandler = (job: JobRow) => Promise<unknown>;

export interface RunnerOptions {
  queue: JobQueue;
  handlers: Record<string, JobHandler>;
  workerId: string;
  /** Which lane this runner serves (for logs and /health). */
  lane?: string;
  concurrency: number;
  pollIntervalMs: number;
  log?: Logger;
  /** Called for every failed job and poll error (e.g. Sentry). */
  onError?: (err: unknown, context: Record<string, unknown>) => void;
}

export interface RunnerStatus {
  running: boolean;
  in_flight: number;
  processed: number;
  failed: number;
  last_job: { id: number; type: string; ok: boolean; at: string; ms: number } | null;
  last_poll_error: string | null;
}

/** Interruptible sleep. */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const t = setTimeout(done, ms);
    function done() {
      clearTimeout(t);
      signal.removeEventListener('abort', done);
      resolve();
    }
    signal.addEventListener('abort', done, { once: true });
  });
}

/**
 * Pulls jobs from Postgres (claim_job uses FOR UPDATE SKIP LOCKED, so any number of
 * replicas can run this safely) and dispatches them to handlers with bounded concurrency.
 */
export class JobRunner {
  private abort = new AbortController();
  private slots: Promise<void>[] = [];
  private readonly log: Logger;
  readonly status: RunnerStatus = {
    running: false, in_flight: 0, processed: 0, failed: 0, last_job: null, last_poll_error: null,
  };

  constructor(private readonly opts: RunnerOptions) {
    this.log = opts.log ?? silentLogger;
  }

  start(): void {
    if (this.status.running) return;
    this.status.running = true;
    this.abort = new AbortController();
    for (let i = 0; i < this.opts.concurrency; i++) this.slots.push(this.loop(i));
    this.log.info('job runner started', { worker: this.opts.workerId, lane: this.opts.lane, concurrency: this.opts.concurrency, types: Object.keys(this.opts.handlers) });
  }

  /** Stop claiming new jobs and wait for in-flight ones to finish. */
  async stop(): Promise<void> {
    if (!this.status.running) return;
    this.status.running = false;
    this.abort.abort();
    await Promise.all(this.slots);
    this.slots = [];
    this.log.info('job runner stopped', { lane: this.opts.lane, processed: this.status.processed, failed: this.status.failed });
  }

  /** Claim and run at most one job. Returns false when the queue is empty. */
  async tick(): Promise<boolean> {
    const types = Object.keys(this.opts.handlers);
    const job = await this.opts.queue.claim(this.opts.workerId, types);
    this.status.last_poll_error = null;
    if (!job) return false;
    const handler = this.opts.handlers[job.type];
    const started = Date.now();
    this.status.in_flight++;
    try {
      if (!handler) throw new Error(`no handler for job type ${job.type}`);
      await handler(job);
      await this.opts.queue.complete(job.id, this.opts.workerId);
      this.status.processed++;
      this.status.last_job = { id: job.id, type: job.type, ok: true, at: new Date().toISOString(), ms: Date.now() - started };
    } catch (err) {
      this.status.failed++;
      this.status.last_job = { id: job.id, type: job.type, ok: false, at: new Date().toISOString(), ms: Date.now() - started };
      this.log.error('job failed', { job: job.id, type: job.type, attempt: job.attempts, error: errorMessage(err) });
      this.opts.onError?.(err, { job: job.id, type: job.type, attempt: job.attempts, blurb: job.blurb_id });
      try {
        await this.opts.queue.fail(job.id, errorMessage(err), this.opts.workerId);
      } catch (e) {
        this.log.error('could not record job failure', { job: job.id, error: errorMessage(e) });
      }
    } finally {
      this.status.in_flight--;
    }
    return true;
  }

  private async loop(slot: number): Promise<void> {
    let backoff = this.opts.pollIntervalMs;
    while (!this.abort.signal.aborted) {
      try {
        const worked = await this.tick();
        backoff = this.opts.pollIntervalMs;
        if (!worked) await sleep(this.opts.pollIntervalMs, this.abort.signal);
      } catch (err) {
        const message = errorMessage(err);
        if (this.status.last_poll_error !== message) {
          this.log.warn('poll failed', { lane: this.opts.lane, slot, error: message });
          this.opts.onError?.(err, { where: 'poll', lane: this.opts.lane, slot });
        }
        this.status.last_poll_error = message;
        await sleep(backoff, this.abort.signal);
        backoff = Math.min(backoff * 2, 30_000);
      }
    }
  }
}

import type { Db } from '../db/index.ts';
import { MAX_SUMMARY_RUNS, SUMMARY_ATTEMPTS, SUMMARY_STALE_MS } from '../config.ts';
import { fetchPageText } from '../safe-fetch.ts';
import type { SummaryProvider } from './provider.ts';

export interface SummaryDeps {
  provider: SummaryProvider;
  fetchPage?: (link: string) => Promise<string>;
  now: () => Date;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Writes the summary for one topic. Runs in the background after the topic is saved. Retries the
 * provider up to three times, then marks the summary failed ("Summary unavailable" with Retry).
 * If the topic is edited while this runs, the stale result is thrown away.
 */
export async function runSummary(db: Db, topicId: number, deps: SummaryDeps): Promise<'ready' | 'failed' | 'skipped'> {
  const claim = await db.query<{
    title: string;
    description: string;
    link: string | null;
    summary_version: number;
    summary_runs: number;
  }>(
    `update topics set summary_runs = summary_runs + 1
      where id = $1 and summary_status = 'pending' and summary_runs < $2
        and withdrawn_at is null and removed_at is null
      returning title, description, link, summary_version, summary_runs`,
    [topicId, MAX_SUMMARY_RUNS],
  );
  const t = claim.rows[0];
  if (!t) {
    await db.query(
      `update topics set summary_status = 'failed', summary_note = 'limit'
        where id = $1 and summary_status = 'pending' and summary_runs >= $2`,
      [topicId, MAX_SUMMARY_RUNS],
    );
    return 'skipped';
  }

  let pageText: string | null = null;
  let descriptionOnly = false;
  if (t.link && process.env.LINK_FETCH === 'off') {
    descriptionOnly = true;
  } else if (t.link) {
    try {
      pageText = await (deps.fetchPage ?? fetchPageText)(t.link);
    } catch {
      descriptionOnly = true;
    }
  }

  const sleep = deps.sleep ?? defaultSleep;
  let summary: string | null = null;
  for (let attempt = 0; attempt < SUMMARY_ATTEMPTS && summary === null; attempt++) {
    if (attempt > 0) await sleep(500 * 2 ** (attempt - 1));
    try {
      const s = await deps.provider.summarize({ title: t.title, description: t.description, pageText });
      if (s.trim()) summary = s.trim();
    } catch {
      // retry
    }
  }

  if (summary === null) {
    await db.query(
      `update topics set summary_status = 'failed', summary_note = null where id = $1 and summary_version = $2`,
      [topicId, t.summary_version],
    );
    return 'failed';
  }
  await db.query(
    `update topics set summary = $3, summary_status = 'ready', summary_note = $4
      where id = $1 and summary_version = $2`,
    [topicId, t.summary_version, summary, descriptionOnly ? 'description_only' : null],
  );
  return 'ready';
}

/** Puts a failed (or stuck) summary back in the queue. Returns false once the limit is reached. */
export async function requestRetry(db: Db, topicId: number, now: Date): Promise<boolean> {
  const r = await db.query(
    `update topics set summary_status = 'pending', summary_note = null, summary_version = summary_version + 1,
            summary_requested_at = $2
      where id = $1 and summary_runs < $3 and withdrawn_at is null and removed_at is null
        and (summary_status = 'failed' or (summary_status = 'pending' and summary_requested_at < $4))`,
    [topicId, now, MAX_SUMMARY_RUNS, new Date(now.getTime() - SUMMARY_STALE_MS)],
  );
  return r.rowCount > 0;
}

/** Topics the daily job should try again: failed, or stuck pending, in weeks not yet archived. */
export async function topicsNeedingRetry(db: Db, now: Date, limit = 20): Promise<number[]> {
  const r = await db.query<{ id: number }>(
    `select t.id from topics t join weeks w on w.id = t.week_id
      where t.withdrawn_at is null and t.removed_at is null and t.summary_runs < $2
        and w.closed_at is null and w.show_at > $1
        and (t.summary_status = 'failed' or (t.summary_status = 'pending' and t.summary_requested_at < $3))
      order by t.id limit $4`,
    [now, MAX_SUMMARY_RUNS, new Date(now.getTime() - SUMMARY_STALE_MS), limit],
  );
  return r.rows.map((x) => x.id);
}

export type SummaryView = 'pending' | 'ready' | 'unavailable';

/** What a card shows. A pending summary older than a couple of minutes counts as unavailable. */
export function summaryView(
  t: { summary_status: string; summary_requested_at: Date | null; summary: string | null },
  now: Date,
): SummaryView {
  if (t.summary_status === 'ready' && t.summary) return 'ready';
  if (t.summary_status === 'pending') {
    const at = t.summary_requested_at ? new Date(t.summary_requested_at).getTime() : 0;
    if (now.getTime() - at < SUMMARY_STALE_MS) return 'pending';
  }
  return 'unavailable';
}

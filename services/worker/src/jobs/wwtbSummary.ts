/**
 * WWTB: write the AI summary for one team topic ('wwtb_summary' jobs, queued by the database when a
 * topic is added, edited or retried). The job carries the topic's summary version; if the topic
 * changed since, the database hands back nothing and the job ends quietly.
 *
 * Failures retry through the normal job queue (max_attempts 4: the first try plus three retries).
 * On the last attempt the topic is marked failed, so the card shows "Summary unavailable" with a
 * Retry button. A link that can't be read never fails the job: the summary is written from the
 * title and description and marked "from description only". When nobody typed a title, a short
 * AI headline is written too; if that part fails, the topic keeps the heading made from its context.
 */
import { type Budget, PRICES, unlimitedBudget } from '../ai/budget';
import { errorMessage, type Logger, silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';
import { fetchPageText } from '../wwtb/linkText';
import type { Summarizer } from '../wwtb/summarize';

export interface WwtbSummaryDeps {
  store: Pick<BlurbStore, 'rpc'>;
  summarizer: Summarizer | null;
  fetchPage?: (link: string) => Promise<string>;
  budget?: Budget;
  log?: Logger;
}

export type SummaryOutcome = 'ready' | 'stale';

export async function wwtbSummaryJob(job: JobRow, deps: WwtbSummaryDeps): Promise<SummaryOutcome> {
  const log = deps.log ?? silentLogger;
  const payload = (job.payload ?? {}) as { topic_id?: unknown; version?: unknown };
  const topicId = Number(payload.topic_id);
  const version = Number(payload.version);
  if (!Number.isInteger(topicId) || !Number.isInteger(version)) throw new Error('wwtb_summary job without topic_id/version');

  try {
    const input = await deps.store.rpc<{ title: string; description: string; link: string | null; title_auto?: boolean } | null>('wwtb_summary_input', {
      p_topic: topicId, p_version: version,
    });
    if (!input) return 'stale';
    if (!deps.summarizer) throw new Error('no summary provider (OPENAI_API_KEY not set)');
    const budget = deps.budget ?? unlimitedBudget;
    if (!(await budget.allow())) throw new Error('daily AI budget reached');

    let pageText: string | null = null;
    let descriptionOnly = false;
    if (input.link) {
      try {
        pageText = await (deps.fetchPage ?? fetchPageText)(input.link);
      } catch (err) {
        descriptionOnly = true;
        log.info('wwtb link not readable; summarizing the description', { topic: topicId, error: errorMessage(err) });
      }
    }
    const titleAuto = input.title_auto === true;
    const data = { title: input.title, description: input.description, link: input.link, pageText, titleAuto };
    const summary = await deps.summarizer.summarize(data);
    await budget.record('openai', 'wwtb_summary', 1, PRICES.enrichPerCall);
    let headline = '';
    if (titleAuto && deps.summarizer.headline) {
      try {
        headline = await deps.summarizer.headline(data);
        await budget.record('openai', 'wwtb_headline', 1, PRICES.enrichPerCall);
      } catch (err) {
        log.info('wwtb headline failed; keeping the automatic heading', { topic: topicId, error: errorMessage(err) });
      }
    }
    await deps.store.rpc('wwtb_summary_done', {
      p_topic: topicId, p_version: version, p_summary: summary, p_description_only: descriptionOnly,
      ...(headline ? { p_title: headline } : {}),
    });
    return 'ready';
  } catch (err) {
    if (job.attempts >= job.max_attempts) {
      await deps.store.rpc('wwtb_summary_failed', { p_topic: topicId, p_version: version }).catch(() => {});
    }
    throw err;
  }
}

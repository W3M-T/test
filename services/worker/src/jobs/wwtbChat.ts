/**
 * WWTB team chat jobs.
 *
 * 'wwtb_chat_link': a preview card (title, description, site) for the first link in a message.
 *   Queued by the database when a message with a link is sent or edited. The page is read through
 *   the same guarded fetch as topic summaries (public addresses only, 5 s, 200 KB). A page that
 *   can't be read marks the preview failed: the message just shows the plain link. No AI, no budget.
 *   Video and audio sites (YouTube, Vimeo, Spotify, ...) are asked through their oEmbed endpoint
 *   first, which gives the real title, channel and thumbnail.
 *
 * 'wwtb_chat_summary': an AI catch-up of the chat, asked for with "Catch me up". Uses the daily AI
 *   budget. On the last attempt the summary is marked failed so the room shows "Summary unavailable".
 */
import { type Budget, PRICES, unlimitedBudget } from '../ai/budget';
import { errorMessage, type Logger, silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';
import { type ChatSummarizer, type ChatSummaryInput, parsePreview } from '../wwtb/chat';
import { fetchPage, type FetchedPage } from '../wwtb/linkText';
import { fetchOEmbed } from '../wwtb/oembed';

export interface WwtbChatLinkDeps {
  store: Pick<BlurbStore, 'rpc'>;
  fetch?: (link: string) => Promise<FetchedPage>;
  log?: Logger;
}

export async function wwtbChatLinkJob(job: JobRow, deps: WwtbChatLinkDeps): Promise<'ready' | 'failed' | 'stale'> {
  const log = deps.log ?? silentLogger;
  const payload = (job.payload ?? {}) as { message_id?: unknown; url?: unknown };
  const messageId = Number(payload.message_id);
  const url = typeof payload.url === 'string' ? payload.url : '';
  if (!Number.isInteger(messageId) || !url) throw new Error('wwtb_chat_link job without message_id/url');

  const current = await deps.store.rpc<boolean>('wwtb_worker_chat_link_input', { p_message: messageId, p_url: url });
  if (!current) return 'stale';
  let preview: { title: string; description: string; site: string; image: string | null } | null = null;
  const fetcher = deps.fetch ?? fetchPage;
  preview = await fetchOEmbed(url, fetcher);
  if (!preview) {
    try {
      const page = await fetcher(url);
      preview = page.contentType.includes('html')
        ? { ...parsePreview(page.body, page.url), image: null }
        : { title: '', description: '', site: page.url.hostname.replace(/^www\./i, ''), image: null };
    } catch (err) {
      log.info('wwtb chat link not readable', { message: messageId, error: errorMessage(err) });
    }
  }
  if (!preview || (!preview.title && !preview.description && !preview.image)) {
    await deps.store.rpc('wwtb_worker_chat_link_failed', { p_message: messageId, p_url: url });
    return 'failed';
  }
  const done = { p_message: messageId, p_url: url, p_title: preview.title, p_description: preview.description, p_site: preview.site };
  if (preview.image) {
    try {
      await deps.store.rpc('wwtb_worker_chat_link_done', { ...done, p_image: preview.image });
    } catch (err) {
      // A database without the thumbnail column (20261219000001) still gets the title and channel.
      log.info('wwtb chat link thumbnail not saved', { message: messageId, error: errorMessage(err) });
      await deps.store.rpc('wwtb_worker_chat_link_done', done);
    }
  } else {
    await deps.store.rpc('wwtb_worker_chat_link_done', done);
  }
  return 'ready';
}

export interface WwtbChatSummaryDeps {
  store: Pick<BlurbStore, 'rpc'>;
  summarizer: ChatSummarizer | null;
  budget?: Budget;
}

export async function wwtbChatSummaryJob(job: JobRow, deps: WwtbChatSummaryDeps): Promise<'ready' | 'stale'> {
  const payload = (job.payload ?? {}) as { message_id?: unknown };
  const messageId = Number(payload.message_id);
  if (!Number.isInteger(messageId)) throw new Error('wwtb_chat_summary job without message_id');
  try {
    const input = await deps.store.rpc<ChatSummaryInput | null>('wwtb_worker_chat_summary_input', { p_message: messageId });
    if (!input) return 'stale';
    if (!deps.summarizer) throw new Error('no summary provider (OPENAI_API_KEY not set)');
    if (!input.messages?.length) throw new Error('nothing to summarize');
    const budget = deps.budget ?? unlimitedBudget;
    if (!(await budget.allow())) throw new Error('daily AI budget reached');
    const text = await deps.summarizer.summarize(input);
    await budget.record('openai', 'wwtb_chat_summary', 1, PRICES.enrichPerCall);
    await deps.store.rpc('wwtb_worker_chat_summary_done', { p_message: messageId, p_body: text });
    return 'ready';
  } catch (err) {
    if (job.attempts >= job.max_attempts) {
      await deps.store.rpc('wwtb_worker_chat_summary_failed', { p_message: messageId }).catch(() => {});
    }
    throw err;
  }
}

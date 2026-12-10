import type { Topic, Week } from './types';
import { fmtDayTime } from './time';

/** Per person per week (the database enforces it too). */
export const MAX_TOPICS_PER_PERSON = 20;
export const MAX_PICKS = 5;
export const MAX_SUMMARY_RUNS = 10;
export const TITLE_MAX = 120;
export const DESCRIPTION_MAX = 500;
export const LINK_MAX = 2000;
/** A summary still "pending" after this long is shown as unavailable (with Retry). */
export const SUMMARY_STALE_MS = 15 * 60 * 1000;

/** "example.com" for display. */
export function siteName(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, '');
  } catch {
    return link;
  }
}

/** Client-side check before submitting (the database checks again): absolute http(s), no credentials. */
export function linkError(input: string): string | null {
  const raw = input.trim();
  if (!raw) return null;
  if (raw.length > LINK_MAX) return 'Links can be up to 2,000 characters.';
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'Links must start with http:// or https://.';
  }
  if ((u.protocol !== 'http:' && u.protocol !== 'https:') || !u.hostname || u.username || u.password) {
    return 'Links must start with http:// or https://.';
  }
  return null;
}

/** Only http(s) links are ever rendered as links (the database refuses anything else anyway). */
export function safeHref(link: string | null): string | null {
  if (!link) return null;
  return linkError(link) === null ? link : null;
}

export type SummaryView = 'pending' | 'ready' | 'unavailable';

export function summaryView(t: Pick<Topic, 'summary_status' | 'summary_requested_at' | 'summary'>, now: Date): SummaryView {
  if (t.summary_status === 'ready' && t.summary) return 'ready';
  if (t.summary_status === 'pending') {
    const at = t.summary_requested_at ? new Date(t.summary_requested_at).getTime() : 0;
    if (now.getTime() - at < SUMMARY_STALE_MS) return 'pending';
  }
  return 'unavailable';
}

/** Most thumbs-ups first; ties go to the one added first. The order the five are filled in at the lock. */
export function byVotes(topics: Topic[]): Topic[] {
  return [...topics].sort((a, b) => (b.votes ?? 0) - (a.votes ?? 0) || a.created_at.localeCompare(b.created_at) || a.id - b.id);
}

/** The five that would fill the show if the board locked now: the top thumbs-ups (at least one each). */
export function topFive(topics: Topic[]): Topic[] {
  return byVotes(topics.filter((t) => (t.votes ?? 0) > 0)).slice(0, MAX_PICKS);
}

export function picksOf(topics: Topic[]): Topic[] {
  return topics.filter((t) => t.position !== null).sort((a, b) => a.position! - b.position!);
}

export function rundownText(week: Week, picks: Topic[], now: Date): string {
  const lines = [`WWTB rundown · ${fmtDayTime(new Date(week.show_at), week.tz)}`, `${picks.length} of ${MAX_PICKS} selected`, ''];
  for (const t of picks) {
    lines.push(`${t.position}. ${t.title}`);
    lines.push(`   Submitted by ${t.member_name}`);
    const summary = summaryView(t, now) === 'ready' ? t.summary : null;
    const text = summary ? `AI summary: ${summary}` : t.description.replace(/\s+/g, ' ');
    if (text) lines.push(`   ${text}`);
    if (t.link) lines.push(`   ${t.link}`);
    lines.push('');
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

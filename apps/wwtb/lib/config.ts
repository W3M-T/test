// Rules from the build brief, kept in one place.
export const MAX_TOPICS_PER_PERSON = 5;
export const MAX_PICKS = 5;
export const TITLE_MAX = 120;
export const DESCRIPTION_MAX = 500;
export const LINK_MAX = 2000;
export const MAX_SUMMARY_RUNS = 10;
/** One attempt plus up to three retries. */
export const SUMMARY_ATTEMPTS = 4;
/** A summary still "pending" after this long is shown as unavailable (the background run died). */
export const SUMMARY_STALE_MS = 2 * 60 * 1000;

export const SESSION_DAYS = 30;
export const SESSION_COOKIE = 'wwtb_session';

export const THROTTLE_EMAIL_MAX = 5;
export const THROTTLE_EMAIL_WINDOW_MS = 15 * 60 * 1000;
export const THROTTLE_IP_MAX = 20;
export const THROTTLE_IP_WINDOW_MS = 60 * 60 * 1000;

export const SHOW_TIME = { hour: 17, minute: 30 };

export const MSG = {
  badSignIn: "That email and code don't match. Check both and try again.",
  throttled: 'Too many tries. Wait a few minutes before trying again.',
  locked: 'Submissions are closed for this week. Your text is still here if you want to keep it.',
  topicCap: `You've already added ${MAX_TOPICS_PER_PERSON} topics this week. Withdraw one to add another.`,
  fiveSelected: 'Five already selected. Deselect one first.',
  notSelecting: 'Selecting opens when submissions close.',
  archived: 'This week is archived and read-only.',
} as const;

export function boardTz(): string {
  return process.env.BOARD_TZ || 'America/Chicago';
}

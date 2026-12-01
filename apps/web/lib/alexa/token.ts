/**
 * AudioPlayer tokens carry the whole queue state so Next / Previous / NearlyFinished can
 * be answered statelessly (no session storage on Vercel):
 *   v1|<mode>|<topic or ->|<current id>|<recent ids, oldest first, comma separated>
 * Alexa caps tokens at 1024 characters; we drop the oldest history to fit.
 */
import type { FeedMode } from '@poddn/core';

export interface QueueState {
  mode: FeedMode;
  topic: string | null;
  current: string;
  /** Previously played ids, oldest first (not including current). */
  recent: string[];
}

const MODES: FeedMode[] = ['for_you', 'following', 'trending', 'topic'];
export const TOKEN_MAX = 1024;
export const RECENT_MAX = 20;

export function encodeToken(s: QueueState): string {
  let recent = s.recent.filter((id) => id && id !== s.current).slice(-RECENT_MAX);
  const build = () => ['v1', s.mode, s.topic ?? '-', s.current, recent.join(',')].join('|');
  let token = build();
  while (token.length > TOKEN_MAX && recent.length > 0) {
    recent = recent.slice(1);
    token = build();
  }
  return token;
}

export function decodeToken(token: string | null | undefined): QueueState | null {
  if (!token) return null;
  const parts = token.split('|');
  if (parts[0] !== 'v1' || parts.length < 4) return null;
  const mode = parts[1] as FeedMode;
  if (!MODES.includes(mode)) return null;
  const current = parts[3] ?? '';
  if (!current) return null;
  return {
    mode,
    topic: parts[2] && parts[2] !== '-' ? parts[2] : null,
    current,
    recent: (parts[4] ?? '').split(',').filter(Boolean),
  };
}

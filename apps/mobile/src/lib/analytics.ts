/**
 * First-party product analytics: events go to Postgres via track_event (no third-party
 * tracker). Fire-and-forget, batched lightly, never blocks the UI, no content in props.
 */
import type { AnalyticsEvent } from '@poddn/core';
import { getApi } from './api';

const recent = new Map<string, number>();

export function track(event: AnalyticsEvent, props: Record<string, string | number | boolean | null> = {}) {
  // Drop exact repeats within 1s (double-fired handlers).
  const key = `${event}:${JSON.stringify(props)}`;
  const now = Date.now();
  if ((recent.get(key) ?? 0) > now - 1000) return;
  recent.set(key, now);
  if (recent.size > 200) recent.clear();
  getApi().track(event, props).catch(() => {});
}

import { readFileSync } from 'node:fs';

/**
 * The current time. Tests and the local dry run can point WWTB_FAKE_CLOCK_FILE at a file holding
 * an ISO timestamp; this is ignored on Vercel so it can never move a deployed clock.
 */
export function now(): Date {
  const file = process.env.WWTB_FAKE_CLOCK_FILE;
  if (file && !process.env.VERCEL) {
    try {
      const text = readFileSync(file, 'utf8').trim();
      const d = new Date(text);
      if (!Number.isNaN(d.getTime())) return d;
    } catch {
      // fall through to the real clock
    }
  }
  return new Date();
}

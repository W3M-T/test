/**
 * What someone did with one pod in the feed: how much they heard and how much they only read.
 *
 * Time moves the tally only in small forward steps while the pod is playing; jumps are seeks.
 * With sound, that time is listening. With the sound off (captions on a clock), it's reading, kept
 * apart and never reported as a listen. Turn the sound on part-way and the rest is listening.
 * The demo's stand-in clock (no audio file) counts as neither.
 */
import { heardOutcome, readOutcome } from '@poddn/core';

export interface Tally {
  id: string;
  durationMs: number;
  /** ms heard, with sound. */
  ms: number;
  /** ms read, sound off. */
  readMs: number;
  lastT: number;
  /** A completed listen has been reported. */
  done: boolean;
  /** A completed read has been reported. */
  readDone: boolean;
}

export function newTally(id: string, durationMs: number, fromMs = 0): Tally {
  return { id, durationMs, ms: 0, readMs: 0, lastT: fromMs, done: false, readDone: false };
}

export interface PlayerTick { timeMs: number; playing: boolean; simulated: boolean; silent: boolean }

/** Move the tally on to the player's current position. Mutates and returns it. */
export function tallyTick(t: Tally, pb: PlayerTick): Tally {
  const d = pb.timeMs - t.lastT;
  if (pb.playing && d > 0 && d < 2000) {
    if (pb.silent) t.readMs += d;
    else if (!pb.simulated) t.ms += d;
  }
  t.lastT = pb.timeMs;
  return t;
}

export interface TallyReport {
  /** Report with record_listen (null: nothing heard worth reporting). */
  listen: { ms: number; completed: boolean } | null;
  /** Report with record_read (null: nothing read worth reporting). */
  read: { ms: number; completed: boolean } | null;
}

const listenOf = (h: { listened_ms: number; completed: boolean }) => ({ ms: h.listened_ms, completed: h.completed });
const cap = (ms: number, durationMs: number) => (durationMs > 0 ? Math.min(ms, durationMs) : ms);

/**
 * The pod ran to its end. With sound that's a completed listen (as before). With the sound off
 * it's a completed read and never a listen. Marks what it reports so it isn't sent twice.
 */
export function tallyEnd(t: Tally, silent: boolean): TallyReport {
  const durationMs = t.durationMs;
  const out: TallyReport = { listen: null, read: null };
  if (silent) {
    const r = readOutcome(t.readMs, durationMs);
    if (!t.readDone && r.record) {
      t.readDone = true;
      out.read = { ms: r.read_ms, completed: true };
    }
  } else if (!t.done) {
    t.done = true;
    // Part of it was read with the sound off: only what was heard is the listen, and whether it
    // was a complete one is judged on that (heardOutcome in @poddn/core).
    if (t.ms >= 1000) out.listen = t.readMs > 0 ? listenOf(heardOutcome(t.ms, durationMs)) : { ms: cap(t.ms, durationMs), completed: true };
  }
  return out;
}

/** The pod was left (swiped away, feed switched): whatever hasn't been reported yet. */
export function tallyLeave(t: Tally): TallyReport {
  const durationMs = t.durationMs;
  const out: TallyReport = { listen: null, read: null };
  if (!t.done && t.ms >= 1000) out.listen = { ms: cap(t.ms, durationMs), completed: false };
  const r = readOutcome(t.readMs, durationMs);
  if (!t.readDone && r.record) out.read = { ms: r.read_ms, completed: r.completed };
  t.done = true;
  t.readDone = true;
  return out;
}

/**
 * WWTB team chat: pure helpers for the chat screen (merging updates, grouping into days and runs,
 * finding links, who has seen what). No React, no network: tested in test/wwtb-chat.test.ts.
 */
import type { ChatMessage, ChatRead } from './types';

/** Quick reactions offered on every message. */
export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '😮', '🙏', '💯', '👀'] as const;

/** The composer's emoji picker. */
export const EMOJI = [
  '😀', '😁', '😂', '🤣', '😅', '😊', '😍', '😘', '😎', '🤩', '🥳', '😏', '🤔', '🤨', '😐', '🙄',
  '😬', '😮', '😱', '😢', '😭', '😤', '😡', '🤯', '🥶', '😴', '🤝', '👏', '🙌', '👍', '👎', '👊',
  '✌️', '🤞', '💪', '🙏', '👀', '🧠', '❤️', '🔥', '💯', '✅', '❌', '⚡', '🎙️', '🎧', '📺', '📰',
  '🏈', '🏀', '⚽', '🎬', '🎵', '💰', '📈', '📉', '🗳️', '🍿', '☕', '🍕', '🎉', '🚀', '⏰', '📌',
] as const;

export const MAX_PHOTOS = 4;
export const MAX_BODY = 4000;

/** Merges new or changed messages into the list: replaces by id, keeps id order. */
export function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return current;
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** Drops messages hidden with "Delete for me". */
export function withoutHidden(messages: ChatMessage[], hidden: ReadonlySet<number>): ChatMessage[] {
  return hidden.size === 0 || !messages.some((m) => hidden.has(m.id)) ? messages : messages.filter((m) => !hidden.has(m.id));
}

/** What a deleted message says in its place, the WhatsApp way. */
export function deletedText(m: Pick<ChatMessage, 'member_id' | 'deleted_by_admin'>, meId: number | null): string {
  if (m.deleted_by_admin) return 'This message was deleted by the admin';
  return meId !== null && m.member_id === meId ? 'You deleted this message' : 'This message was deleted';
}

export type Token = { kind: 'text'; text: string } | { kind: 'link'; text: string; href: string };

const URL_RE = /https?:\/\/[^\s<>"]+/gi;

/** Splits text into plain runs and http(s) links (trailing punctuation stays text). */
export function linkify(text: string): Token[] {
  const out: Token[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    let url = m[0];
    const trail = /[).,!?;:'"]+$/.exec(url)?.[0] ?? '';
    url = url.slice(0, url.length - trail.length);
    const start = m.index ?? 0;
    if (start > last) out.push({ kind: 'text', text: text.slice(last, start) });
    let href: string | null = null;
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') href = u.href;
    } catch {
      href = null;
    }
    out.push(href ? { kind: 'link', text: url, href } : { kind: 'text', text: url });
    last = start + url.length;
  }
  if (last < text.length) out.push({ kind: 'text', text: text.slice(last) });
  return out.reduce<Token[]>((acc, t) => {
    const prev = acc.at(-1);
    if (t.kind === 'text' && prev?.kind === 'text') prev.text += t.text;
    else acc.push({ ...t });
    return acc;
  }, []);
}

/** A short message made only of emoji (shown large). */
export function isEmojiOnly(text: string): boolean {
  const t = text.replace(/\s+/g, '');
  if (!t || t.length > 24) return false;
  return /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|‍|️|⃣)+$/u.test(t) && !/^[0-9#*]+$/.test(t);
}

/** Local calendar day key, "2026-12-08". */
export function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** "Today", "Yesterday", "Monday" (this week) or "Mon, Dec 7" / "Dec 7, 2025". */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((start(now) - start(d)) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff > 1 && diff < 7) return d.toLocaleDateString('en-US', { weekday: 'long' });
  if (d.getFullYear() === now.getFullYear()) return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function timeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

export type Row =
  | { kind: 'day'; key: string; label: string }
  | { kind: 'unread'; key: string }
  | { kind: 'message'; key: string; message: ChatMessage; first: boolean; last: boolean };

/**
 * Rows for the list: a day line when the day changes, a "New messages" line before the first
 * unread message from someone else, and each message marked first/last of its run (same author,
 * within 5 minutes, nothing in between) so names and avatars show once per run.
 */
export function buildRows(messages: ChatMessage[], opts: { unreadAfter?: number | null; meId?: number | null; now?: Date } = {}): Row[] {
  const rows: Row[] = [];
  let day = '';
  let unreadShown = false;
  const runKey = (m: ChatMessage) => (m.kind === 'text' && !m.deleted ? `t${m.member_id}` : `${m.kind}${m.id}`);
  messages.forEach((m, i) => {
    const k = dayKey(m.created_at);
    if (k !== day) {
      day = k;
      rows.push({ kind: 'day', key: `day-${k}`, label: dayLabel(m.created_at, opts.now) });
    }
    if (!unreadShown && opts.unreadAfter != null && m.id > opts.unreadAfter && m.member_id !== opts.meId && m.kind !== 'system') {
      unreadShown = true;
      rows.push({ kind: 'unread', key: 'unread' });
    }
    const prev = messages[i - 1];
    const next = messages[i + 1];
    const near = (a: ChatMessage, b: ChatMessage) =>
      runKey(a) === runKey(b) && dayKey(a.created_at) === dayKey(b.created_at) &&
      Math.abs(new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) < 5 * 60_000;
    const first = !prev || !near(prev, m) || (unreadShown && rows.at(-1)?.kind === 'unread');
    const last = !next || !near(m, next);
    rows.push({ kind: 'message', key: `m${m.id}`, message: m, first, last });
  });
  return rows;
}

/** Names of the others who have read up to (at least) this message. */
export function seenBy(messageId: number, reads: ChatRead[], members: { id: number; name: string }[], meId: number | null): string[] {
  const names = new Map(members.map((m) => [m.id, m.name]));
  return reads
    .filter((r) => r.member_id !== meId && r.last_read_id >= messageId && names.has(r.member_id))
    .map((r) => names.get(r.member_id)!);
}

/** "Ann, Bob and Cy". */
export function listNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export function snippet(text: string, max = 90): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** The newest message id in the list (0 when empty). */
export function lastId(messages: ChatMessage[]): number {
  return messages.length ? messages[messages.length - 1]!.id : 0;
}

/** Display size for a photo inside a bubble, keeping its shape. */
export function photoBox(w: number, h: number, maxW: number, maxH: number): { width: number; height: number } {
  if (!w || !h) return { width: maxW, height: Math.round(maxW * 0.75) };
  const scale = Math.min(maxW / w, maxH / h, 1);
  return { width: Math.round(w * scale), height: Math.round(h * scale) };
}

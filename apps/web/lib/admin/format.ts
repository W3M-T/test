/** Pure formatting for the admin dashboard: numbers, deltas, dates, event sentences, chart ticks. */
import { getTag, getTopic, REPORT_REASONS } from '@poddn/core';
import type { AdminEvent, PersonStatus } from './types';

/** 1,284 under 10,000; 12.9K / 4.2M above (one style per figure). */
export function compact(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return '0';
  const a = Math.abs(v);
  if (a < 10_000) return v.toLocaleString('en-US', { maximumFractionDigits: a < 10 && v % 1 ? 1 : 0 });
  if (a < 1_000_000) return `${(v / 1000).toFixed(a < 100_000 ? 1 : 0).replace(/\.0$/, '')}K`;
  return `${(v / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

export function pct(part: number, whole: number): string {
  if (!whole) return '0%';
  const p = (part / whole) * 100;
  return `${p >= 10 || p === 0 ? Math.round(p) : p.toFixed(1).replace(/\.0$/, '')}%`;
}

export interface Delta { text: string; dir: 'up' | 'down' | 'flat'; label: string }

/** Change vs the previous period. "New" when there was nothing before. */
export function delta(cur: number, prev: number, periodDays: number): Delta {
  const label = `vs previous ${periodDays} days`;
  if (cur === prev) return { text: 'No change', dir: 'flat', label };
  if (!prev) return { text: `+${compact(cur)} new`, dir: 'up', label };
  const p = ((cur - prev) / prev) * 100;
  const dir = p > 0 ? 'up' : 'down';
  const r = Math.abs(p) >= 10 ? Math.round(p) : Number(p.toFixed(1));
  return { text: `${r > 0 ? '+' : ''}${r}%`, dir, label };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "2026-11-06" → "Nov 6" (date-only strings are calendar days; no time zone shift). */
export function dayLabel(day: string): string {
  const [, m, d] = day.split('-').map(Number);
  return m && d ? `${MONTHS[m - 1]} ${d}` : day;
}

export function weekLabel(day: string): string {
  return `Week of ${dayLabel(day)}`;
}

/** "3m ago", "5h ago", "2d ago", then a date. */
export function ago(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) return 'never';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return 'never';
  const m = Math.max(0, Math.round((now - t) / 60_000));
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 60) return `${d}d ago`;
  return dateTime(iso, false);
}

export function dateTime(iso: string | null | undefined, withTime = true): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toLocaleString('en-US', withTime
    ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
}

export function duration(ms: number | null | undefined): string {
  const s = Math.round(Number(ms ?? 0) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const usd = (n: number | null | undefined) => `$${Number(n ?? 0).toFixed(2)}`;

export const categoryName = (slug: string) => getTopic(slug)?.name ?? (slug === 'none' ? 'No category' : slug);
export const tagName = (slug: string) => getTag(slug)?.name ?? slug;
const reasonName = (id: unknown) => REPORT_REASONS.find((r) => r.id === id)?.label ?? String(id ?? 'no reason');

export const STATUS_LABEL: Record<PersonStatus, string> = {
  active: 'Active', unconfirmed: 'Email not confirmed', suspended: 'Suspended', banned: 'Banned', deleted: 'Deleted',
};

const DEVICE_NAME: Record<string, string> = { alexa: 'an Alexa device', glasses: 'smart glasses', vr: 'a VR headset', web: 'a browser', other: 'a device' };
const SOURCE_NAME: Record<string, string> = {
  feed: 'Feed', profile: 'Profile page', thread: 'Replies', search: 'Search', share: 'Shared link', alexa: 'Alexa', glasses: 'Smart glasses',
  web: 'Web player', vr: 'VR', unknown: 'Unknown',
};
export const sourceName = (k: string) => SOURCE_NAME[k] ?? k.replace(/_/g, ' ');
export const deviceName = (k: string) => (DEVICE_NAME[k] ?? k).replace(/^an? /, '').replace(/^./, (c) => c.toUpperCase());

const title = (d: Record<string, unknown>) => (typeof d.title === 'string' && d.title.trim() ? `“${d.title.trim()}”` : 'an untitled pod');
const handle = (d: Record<string, unknown>) => (typeof d.handle === 'string' && d.handle ? `@${d.handle}` : 'a deleted account');

/** What someone did, as a short sentence without the actor ("posted “Night feeds”"). */
export function eventSentence(e: Pick<AdminEvent, 'kind' | 'detail'>): string {
  const d = e.detail ?? {};
  switch (e.kind) {
    case 'joined': return 'signed up';
    case 'confirmed_email': return 'confirmed their email';
    case 'finished_profile': return 'finished their profile';
    case 'posted': return `${d.reply ? 'replied with' : 'posted'} ${title(d)}${d.status && d.status !== 'ready' ? ` (${String(d.status)})` : ''}`;
    case 'listened': return `listened to ${title(d)} for ${Number(d.seconds ?? 0)}s${d.completed ? ', to the end' : ''}`;
    case 'commented': return `commented on ${title(d)}${d.hidden ? ' (hidden by moderation)' : ''}`;
    case 'liked': return `liked ${title(d)}`;
    case 'saved': return `saved ${title(d)}`;
    case 'shared': return `shared ${title(d)}${d.channel ? ` via ${String(d.channel)}` : ''}`;
    case 'followed': return `followed ${handle(d)}`;
    case 'blocked': return `blocked ${handle(d)}`;
    case 'blocked_anonymous': return 'blocked an anonymous poster';
    case 'reported': return `reported a ${String(d.target_type ?? 'post') === 'blurb' ? 'pod' : String(d.target_type ?? 'post')} for ${reasonName(d.reason).toLowerCase()}`;
    case 'moderated': return `was moderated: ${String(d.action ?? 'action')}${d.reason ? ` (${String(d.reason)})` : ''}`;
    case 'changed_username': return `changed username from @${String(d.old_handle ?? '?')}`;
    case 'paired_device': return `paired ${DEVICE_NAME[String(d.device)] ?? 'a device'}`;
    default: return String(e.kind);
  }
}

/** Extra line under an event: the comment text, the profile tags. */
export function eventExtra(e: Pick<AdminEvent, 'kind' | 'detail'>): string | null {
  const d = e.detail ?? {};
  if (e.kind === 'commented' && typeof d.text === 'string') return d.text;
  if (e.kind === 'finished_profile' && Array.isArray(d.tags) && d.tags.length) return d.tags.map((t) => tagName(String(t))).join(', ');
  return null;
}

export const EVENT_GROUPS: { label: string; kinds: AdminEvent['kind'][] }[] = [
  { label: 'Sign-ups', kinds: ['joined', 'confirmed_email', 'finished_profile'] },
  { label: 'Posts', kinds: ['posted'] },
  { label: 'Listens', kinds: ['listened'] },
  { label: 'Comments', kinds: ['commented'] },
  { label: 'Likes & saves', kinds: ['liked', 'saved', 'shared'] },
  { label: 'Follows', kinds: ['followed'] },
  { label: 'Safety', kinds: ['reported', 'blocked', 'blocked_anonymous', 'moderated'] },
  { label: 'Account', kinds: ['changed_username', 'paired_device'] },
];

/** "Chrome on Mac", "Safari on iPhone", "Poddn app on Android". Never shows the raw string's IDs. */
export function deviceSummary(ua: string | null | undefined): string {
  if (!ua) return 'Unknown device';
  const s = ua;
  const os = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android'
    : /Mac OS X|Macintosh/.test(s) ? 'Mac' : /Windows/.test(s) ? 'Windows' : /CrOS/.test(s) ? 'Chromebook' : /Linux/.test(s) ? 'Linux' : null;
  const app = /Expo|okhttp|CFNetwork|Darwin|Poddn/i.test(s) && !/Mozilla/.test(s) ? 'Poddn app'
    : /Edg\//.test(s) ? 'Edge' : /OPR\//.test(s) ? 'Opera' : /Firefox\//.test(s) ? 'Firefox'
    : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : /node|undici|axios|curl|python/i.test(s) ? 'Script' : 'Browser';
  return os ? `${app} on ${os}` : app;
}

/** Clean y-axis ticks from 0 up to at least max: 0/1/2, 0/5/10, 0/250/500… (3 or 4 ticks). */
export function niceTicks(max: number): number[] {
  const m = Math.max(1, Math.ceil(Number.isFinite(max) ? max : 1));
  if (m <= 3) return Array.from({ length: m + 1 }, (_, i) => i);
  const raw = m / 3;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((f) => f * mag).find((s) => s >= raw && Number.isInteger(s)) ?? Math.ceil(raw);
  const top = Math.ceil(m / step) * step;
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(v);
  return ticks;
}

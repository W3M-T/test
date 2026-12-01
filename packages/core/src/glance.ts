/**
 * Glance cards: the tiny summaries shown on heads-up glasses displays, lock screens,
 * Alexa cards and notifications. Two lines, 32 characters each, no emoji, so any HUD
 * can render them.
 */
import { spokenDuration } from './formats';
import { getTopic } from './topics';
import type { BlurbCard } from './types';

export const GLANCE_LINE_MAX = 32;

export interface GlanceCard {
  line1: string;
  line2: string;
}

const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu;

export function clip(text: string, max = GLANCE_LINE_MAX): string {
  const t = text.replace(EMOJI, '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(' ');
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

type GlanceSource = Pick<BlurbCard, 'title' | 'transcript' | 'topic' | 'duration_ms'> & {
  author: Pick<BlurbCard['author'], 'display_name' | 'handle'>;
};

export function toGlanceCard(b: GlanceSource): GlanceCard {
  const topic = getTopic(b.topic)?.name;
  const who = b.author.display_name || `@${b.author.handle}`;
  const line1 = clip(topic ? `${who} · ${topic}` : who);
  const body = b.title || firstSentence(b.transcript) || 'New blurb';
  return { line1, line2: clip(body) };
}

export function firstSentence(text: string | null | undefined): string {
  if (!text) return '';
  const m = text.trim().match(/^(.{8,}?[.!?])(\s|$)/);
  return (m ? m[1]! : text).trim();
}

/** What the hands-free narrator says before a blurb plays: "Maya, on technology. 48 seconds." */
export function narratorIntro(b: GlanceSource & { is_anonymous?: boolean }): string {
  const who = b.is_anonymous ? 'Someone anonymous' : b.author.display_name || b.author.handle;
  const topic = getTopic(b.topic)?.name.toLowerCase();
  return `${who}${topic ? `, on ${topic}` : ''}. ${spokenDuration(b.duration_ms)}.`;
}

/** Answer to "who is this?" */
export function whoIsThis(b: GlanceSource & { is_anonymous?: boolean; created_at?: string }): string {
  if (b.is_anonymous) return 'This one was posted anonymously.';
  const topic = getTopic(b.topic)?.name.toLowerCase();
  const name = b.author.display_name || b.author.handle.replace(/[_.]/g, ' ');
  return `This is ${name}${topic ? `, talking about ${topic}` : ''}.`;
}

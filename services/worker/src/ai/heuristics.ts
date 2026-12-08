import { clip, firstSentence, MAX_TAGS, TAGS, type TagSlug, type TopicSlug } from '@poddn/core';

/** Title fallback: the first sentence, clipped to a headline length. */
export function heuristicTitle(transcript: string | null | undefined): string | null {
  const s = firstSentence(transcript);
  if (!s) return null;
  return clip(s.replace(/^(so|okay|ok|um+|uh+|well|hey|alright)[,\s]+/i, '').replace(/^\w/, (c) => c.toUpperCase()), 90);
}

const normalize = (text: string) => ` ${text.toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ')} `;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whole-word (or phrase) hits, allowing a plural "s". */
function hits(text: string, terms: Iterable<string>): number {
  let n = 0;
  for (const term of terms) n += text.match(new RegExp(` ${escape(term)}s? `, 'g'))?.length ?? 0;
  return n;
}

/** Words that point at each category (lower case, apostrophes dropped). */
const CATEGORY_WORDS: Record<TopicSlug, readonly string[]> = {
  venting: [
    'vent', 'venting', 'rant', 'exhausted', 'frustrated', 'frustrating', 'overwhelmed', 'burnt out', 'burned out',
    'so tired', 'fed up', 'sick of', 'cant take', 'losing my mind', 'struggling', 'crying', 'cried', 'annoyed', 'hate', 'hardest',
  ],
  tips: [
    'tip', 'advice', 'hack', 'trick', 'what worked', 'try this', 'pro tip', 'recommend', 'helped us', 'how to', 'my advice', 'game changer',
  ],
  wins: [
    'finally', 'proud', 'first time', 'milestone', 'win', 'good news', 'celebrate', 'we did it', 'so happy', 'slept through', 'first steps', 'first word',
  ],
  questions: [
    'question', 'does anyone', 'has anyone', 'anyone else', 'any advice', 'any tips', 'any ideas', 'how do you', 'how did you',
    'what do you', 'what should i', 'should i', 'is it normal', 'is this normal', 'help me', 'any suggestions', 'what would you',
  ],
  funny: [
    'funny', 'hilarious', 'laugh', 'laughing', 'laughed', 'lol', 'cracked me up', 'cracking up', 'died laughing', 'cant stop laughing',
    'so funny', 'the funniest', 'you wont believe what', 'out of the mouths', 'kids say the', 'couldnt keep a straight face', 'joke',
  ],
};

/** Category fallback: the category with the most keyword hits; null when nothing points anywhere. */
export function heuristicTopic(transcript: string | null | undefined): TopicSlug | null {
  if (!transcript) return null;
  const text = normalize(transcript);
  let best: { slug: TopicSlug; n: number } | null = null;
  for (const slug of Object.keys(CATEGORY_WORDS) as TopicSlug[]) {
    const n = hits(text, CATEGORY_WORDS[slug]);
    if (n > 0 && (!best || n > best.n)) best = { slug, n };
  }
  return best?.slug ?? null;
}

/**
 * Tag fallback: tags whose name or words appear, most mentioned first, at most 3 (the AI may use
 * up to 5). Parenting is left out: on Poddn it would fit nearly every pod.
 */
export function heuristicTags(transcript: string | null | undefined, max = 3): TagSlug[] {
  if (!transcript) return [];
  const text = normalize(transcript);
  return TAGS.filter((t) => t.slug !== 'parenting')
    .map((t, i) => ({ slug: t.slug as TagSlug, i, n: hits(text, new Set([t.slug, t.name.toLowerCase(), ...t.aliases])) }))
    .filter((t) => t.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, Math.min(max, MAX_TAGS))
    .map((t) => t.slug);
}

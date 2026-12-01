import { clip, firstSentence, TOPICS, type TopicSlug } from '@poddn/core';

/** Title fallback: the first sentence, clipped to a headline length. */
export function heuristicTitle(transcript: string | null | undefined): string | null {
  const s = firstSentence(transcript);
  if (!s) return null;
  return clip(s.replace(/^(so|okay|ok|um+|uh+|well|hey|alright)[,\s]+/i, '').replace(/^\w/, (c) => c.toUpperCase()), 90);
}

/** Topic fallback: score each topic by keyword hits (name, slug, aliases). */
export function heuristicTopic(transcript: string | null | undefined): TopicSlug | null {
  if (!transcript) return null;
  const text = ` ${transcript.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ')} `;
  let best: { slug: TopicSlug; hits: number } | null = null;
  for (const t of TOPICS) {
    const terms = new Set([t.slug, t.name.toLowerCase(), ...t.aliases]);
    let hits = 0;
    for (const term of terms) {
      const re = new RegExp(` ${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}s? `, 'g');
      hits += text.match(re)?.length ?? 0;
    }
    if (hits > 0 && (!best || hits > best.hits)) best = { slug: t.slug, hits };
  }
  return best?.slug ?? null;
}

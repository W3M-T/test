/**
 * Transcript moderation (OpenAI omni-moderation). Most flags are recorded for human
 * review; only categories that are never acceptable on the platform remove the blurb
 * automatically. People talking about their own struggles are NOT removed.
 */
import type OpenAI from 'openai';

export const REMOVE_CATEGORIES = [
  'sexual/minors',
  'hate/threatening',
  'harassment/threatening',
  'self-harm/instructions',
  'illicit/violent',
] as const;

export interface ModerationResult {
  model: string;
  flagged: boolean;
  remove: boolean;
  categories: string[];
  top_scores: Record<string, number>;
}

export interface Moderator {
  moderate(text: string): Promise<ModerationResult>;
  /** Screens a public image (profile photos). Optional so text-only fakes still fit. */
  moderateImage?(url: string): Promise<ModerationResult>;
}

export function summarizeModeration(
  model: string,
  categories: Record<string, boolean | null | undefined>,
  scores: Record<string, number | null | undefined>,
): ModerationResult {
  const flaggedCats = Object.entries(categories).filter(([, v]) => v).map(([k]) => k).sort();
  const top = Object.entries(scores)
    .filter((e): e is [string, number] => typeof e[1] === 'number')
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  return {
    model,
    flagged: flaggedCats.length > 0,
    remove: flaggedCats.some((c) => (REMOVE_CATEGORIES as readonly string[]).includes(c)),
    categories: flaggedCats,
    top_scores: Object.fromEntries(top.map(([k, v]) => [k, Math.round(v * 1000) / 1000])),
  };
}

export function createOpenAIModerator(client: OpenAI, model = 'omni-moderation-latest'): Moderator {
  return {
    async moderate(text) {
      const res = await client.moderations.create({ model, input: text.slice(0, 30_000) });
      const r = res.results[0];
      if (!r) return { model, flagged: false, remove: false, categories: [], top_scores: {} };
      return summarizeModeration(
        model,
        r.categories as unknown as Record<string, boolean>,
        r.category_scores as unknown as Record<string, number>,
      );
    },
    async moderateImage(url) {
      const res = await client.moderations.create({ model, input: [{ type: 'image_url', image_url: { url } }] });
      const r = res.results[0];
      if (!r) return { model, flagged: false, remove: false, categories: [], top_scores: {} };
      return summarizeModeration(
        model,
        r.categories as unknown as Record<string, boolean>,
        r.category_scores as unknown as Record<string, number>,
      );
    },
  };
}

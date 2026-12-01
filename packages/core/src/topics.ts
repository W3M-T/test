export interface Topic {
  slug: string;
  name: string;
  /** Hue (0–360) used to tint the glass background of blurbs in this topic. */
  hue: number;
  /** Spoken aliases accepted by the voice grammar ("play tech", "play AI"). */
  aliases: readonly string[];
}

export const TOPICS = [
  { slug: 'technology', name: 'Technology', hue: 255, aliases: ['tech', 'ai', 'gadgets', 'software', 'startups'] },
  { slug: 'business', name: 'Business', hue: 210, aliases: ['entrepreneurship', 'founders', 'work'] },
  { slug: 'money', name: 'Money', hue: 150, aliases: ['finance', 'investing', 'crypto', 'personal finance'] },
  { slug: 'relationships', name: 'Relationships', hue: 340, aliases: ['love', 'dating', 'friendship', 'marriage'] },
  { slug: 'politics', name: 'Politics', hue: 0, aliases: ['policy', 'government', 'elections'] },
  { slug: 'culture', name: 'Culture', hue: 300, aliases: ['pop culture', 'society', 'internet'] },
  { slug: 'storytime', name: 'Storytime', hue: 30, aliases: ['stories', 'story', 'life stories'] },
  { slug: 'comedy', name: 'Comedy', hue: 50, aliases: ['funny', 'jokes', 'humor', 'humour'] },
  { slug: 'sports', name: 'Sports', hue: 120, aliases: ['football', 'basketball', 'soccer', 'nba', 'nfl'] },
  { slug: 'music', name: 'Music', hue: 280, aliases: ['songs', 'artists', 'hip hop', 'albums'] },
  { slug: 'health', name: 'Health', hue: 170, aliases: ['fitness', 'wellness', 'mental health', 'nutrition'] },
  { slug: 'science', name: 'Science', hue: 190, aliases: ['space', 'physics', 'biology', 'research'] },
  { slug: 'career', name: 'Career', hue: 225, aliases: ['jobs', 'careers', 'hiring', 'productivity'] },
  { slug: 'parenting', name: 'Parenting', hue: 20, aliases: ['parents', 'kids', 'family'] },
  { slug: 'faith', name: 'Faith', hue: 45, aliases: ['religion', 'spirituality', 'philosophy'] },
  { slug: 'gaming', name: 'Gaming', hue: 265, aliases: ['games', 'video games', 'esports'] },
  { slug: 'food', name: 'Food', hue: 15, aliases: ['cooking', 'recipes', 'restaurants'] },
  { slug: 'travel', name: 'Travel', hue: 180, aliases: ['places', 'trips', 'adventure'] },
  { slug: 'learning', name: 'Learning', hue: 200, aliases: ['education', 'school', 'ideas', 'books'] },
  { slug: 'news', name: 'News', hue: 230, aliases: ['current events', 'headlines', 'world'] },
] as const satisfies readonly Topic[];

export type TopicSlug = (typeof TOPICS)[number]['slug'];

const bySlug = new Map<string, Topic>(TOPICS.map((t) => [t.slug, t]));

export function getTopic(slug: string | null | undefined): Topic | undefined {
  return slug ? bySlug.get(slug) : undefined;
}

export function isTopicSlug(value: string): value is TopicSlug {
  return bySlug.has(value);
}

/** Resolve a spoken or typed word ("tech", "Technology", "AI") to a topic. */
export function matchTopic(input: string): Topic | undefined {
  const q = input.trim().toLowerCase().replace(/[^a-z\s]/g, '');
  if (!q) return undefined;
  for (const t of TOPICS) {
    if (t.slug === q || t.name.toLowerCase() === q) return t;
  }
  for (const t of TOPICS) {
    if (t.aliases.some((a) => a === q)) return t;
  }
  // Plural / partial forgiveness: "sport" → sports, "technologies" → technology
  for (const t of TOPICS) {
    if (q.length >= 4 && (t.slug.startsWith(q) || q.startsWith(t.slug.slice(0, Math.max(4, t.slug.length - 2))))) {
      return t;
    }
  }
  return undefined;
}

/** Two-stop gradient for a topic, as HSL strings usable by web + RN. */
export function topicGradient(slug: string | null | undefined): [string, string] {
  const hue = getTopic(slug)?.hue ?? 330;
  return [`hsl(${hue}, 85%, 62%)`, `hsl(${(hue + 40) % 360}, 80%, 45%)`];
}

/** A single accent colour for chips and orbs. */
export function topicColor(slug: string | null | undefined): string {
  const hue = getTopic(slug)?.hue ?? 330;
  return `hsl(${hue}, 90%, 66%)`;
}

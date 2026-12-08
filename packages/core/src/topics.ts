/**
 * What a pod is about. Every pod has one main category (Venting, Tips, Wins, Questions or Funny), shown on cards and
 * used for feeds, tints and voice commands ("play wins"), and up to 5 tags (#Toddlers, #Dads, …),
 * shown on the pod page and used to filter the feed. The category is stored in `blurbs.topic`;
 * the code keeps the name "topic" for it. Both lists are mirrored in the database (public.topics,
 * public.tags) and checked there.
 */
export interface Topic {
  slug: string;
  name: string;
  /** Hue (0–360) used to tint the glass background of pods in this category. */
  hue: number;
  /** How the narrator says it: "Maya, venting." */
  spoken: string;
  /** One line for the recorder. */
  hint: string;
  /** Spoken or typed words accepted by the voice grammar ("play rants"). */
  aliases: readonly string[];
}

export const TOPICS = [
  { slug: 'venting', name: 'Venting', hue: 345, spoken: 'venting', hint: 'Get it off your chest', aliases: ['vent', 'vents', 'rant', 'rants', 'ranting'] },
  { slug: 'tips', name: 'Tips', hue: 175, spoken: 'with a tip', hint: 'What worked for you', aliases: ['tip', 'advice', 'hack', 'hacks', 'parenting tips'] },
  { slug: 'wins', name: 'Wins', hue: 42, spoken: 'with a win', hint: 'Something to celebrate', aliases: ['win', 'good news', 'celebrations', 'milestones'] },
  { slug: 'questions', name: 'Questions', hue: 265, spoken: 'with a question', hint: 'Ask other parents', aliases: ['question', 'ask', 'asking', 'q and a'] },
  { slug: 'funny', name: 'Funny', hue: 95, spoken: 'with something funny', hint: 'The moments that cracked you up', aliases: ['funny moments', 'humor', 'humour', 'laugh', 'laughs', 'lol', 'joke', 'jokes', 'hilarious', 'comedy'] },
] as const satisfies readonly Topic[];

export type TopicSlug = (typeof TOPICS)[number]['slug'];

const bySlug = new Map<string, Topic>(TOPICS.map((t) => [t.slug, t]));

export function getTopic(slug: string | null | undefined): Topic | undefined {
  return slug ? bySlug.get(slug) : undefined;
}

export function isTopicSlug(value: string): value is TopicSlug {
  return bySlug.has(value);
}

function matchIn<T extends { slug: string; name: string; aliases: readonly string[] }>(list: readonly T[], input: string): T | undefined {
  const q = input.trim().toLowerCase().replace(/[^a-z\s]/g, '').replace(/\s+/g, ' ');
  if (!q) return undefined;
  for (const t of list) {
    if (t.slug === q || t.name.toLowerCase() === q) return t;
  }
  for (const t of list) {
    if (t.aliases.some((a) => a === q)) return t;
  }
  // Plural / partial forgiveness: "win" → wins, "toddler" → toddlers
  for (const t of list) {
    if (q.length >= 3 && (t.slug.startsWith(q) || q.startsWith(t.slug.slice(0, Math.max(4, t.slug.length - 2))))) {
      return t;
    }
  }
  return undefined;
}

/** Resolve a spoken or typed word ("rant", "Tips", "win") to a category. */
export function matchTopic(input: string): Topic | undefined {
  return matchIn(TOPICS, input);
}

/** Two-stop gradient for a category, as HSL strings usable by web + RN. */
export function topicGradient(slug: string | null | undefined): [string, string] {
  const hue = getTopic(slug)?.hue ?? 330;
  return [`hsl(${hue}, 85%, 62%)`, `hsl(${(hue + 40) % 360}, 80%, 45%)`];
}

/** A single accent colour for chips and orbs. */
export function topicColor(slug: string | null | undefined): string {
  const hue = getTopic(slug)?.hue ?? 330;
  return `hsl(${hue}, 90%, 66%)`;
}

// ------------------------------------------------------------------ tags
export interface Tag {
  slug: string;
  name: string;
  /** Tint for chips (signup interests on the phone). */
  hue: number;
  /** Parent tags are offered first; the rest sit behind "More tags". */
  parent: boolean;
  /** Words that suggest this tag (automatic tagging when the poster picked none). */
  aliases: readonly string[];
}

/** A pod can have up to this many tags. */
export const MAX_TAGS = 5;

export const TAGS = [
  { slug: 'newborns', name: 'Newborns', hue: 200, parent: true, aliases: ['newborn', 'baby', 'babies', 'infant', 'infants', 'night feeds', 'night feed', 'breastfeeding', 'nursing', 'formula', 'diapers', 'nappies'] },
  { slug: 'toddlers', name: 'Toddlers', hue: 30, parent: true, aliases: ['toddler', 'terrible twos', 'tantrum', 'tantrums', 'potty training', 'potty', 'preschool', 'daycare'] },
  { slug: 'teens', name: 'Teens', hue: 270, parent: true, aliases: ['teen', 'teenager', 'teenagers', 'high school', 'middle school'] },
  { slug: 'dads', name: 'Dads', hue: 215, parent: true, aliases: ['dad', 'father', 'fathers', 'fatherhood'] },
  { slug: 'moms', name: 'Moms', hue: 330, parent: true, aliases: ['mom', 'moms', 'mother', 'mothers', 'motherhood', 'mama', 'mum', 'mums'] },
  // Every kind of parent: whoever is raising a kid belongs here.
  { slug: 'grandparents', name: 'Grandparents', hue: 40, parent: true, aliases: ['grandparent', 'grandma', 'grandpa', 'grandmother', 'grandfather', 'grandkids', 'grandchildren', 'grandchild', 'nana', 'granny', 'grandparenting'] },
  { slug: 'stepparents', name: 'Step-parents', hue: 160, parent: true, aliases: ['step parent', 'step-parent', 'stepparent', 'stepmom', 'step mom', 'stepdad', 'step dad', 'stepkids', 'step kids', 'blended family', 'blended families'] },
  { slug: 'singleparents', name: 'Single parents', hue: 290, parent: true, aliases: ['single parent', 'single mom', 'single dad', 'solo parent', 'solo parenting', 'single parenting'] },
  { slug: 'foster', name: 'Foster', hue: 100, parent: true, aliases: ['foster care', 'foster parent', 'foster parents', 'fostering', 'foster kid', 'foster kids', 'foster family'] },
  { slug: 'adoption', name: 'Adoption', hue: 350, parent: true, aliases: ['adopt', 'adopted', 'adoptive', 'adopting', 'adoptive parent', 'adoptive parents'] },
  { slug: 'guardians', name: 'Guardians', hue: 230, parent: true, aliases: ['guardian', 'legal guardian', 'kinship care', 'kinship carer', 'kinship caregiver', 'raising my grandkids', 'raising my niece', 'raising my nephew'] },
  { slug: 'technology', name: 'Technology', hue: 255, parent: false, aliases: ['tech', 'ai', 'gadgets', 'software', 'startups', 'screen time'] },
  { slug: 'business', name: 'Business', hue: 210, parent: false, aliases: ['entrepreneurship', 'founders'] },
  { slug: 'money', name: 'Money', hue: 150, parent: false, aliases: ['finance', 'investing', 'budget', 'savings', 'personal finance'] },
  { slug: 'relationships', name: 'Relationships', hue: 340, parent: false, aliases: ['marriage', 'dating', 'friendship', 'co parenting', 'coparenting'] },
  { slug: 'politics', name: 'Politics', hue: 0, parent: false, aliases: ['policy', 'government', 'elections'] },
  { slug: 'culture', name: 'Culture', hue: 300, parent: false, aliases: ['pop culture', 'society', 'internet'] },
  { slug: 'storytime', name: 'Storytime', hue: 30, parent: false, aliases: ['story', 'stories', 'storytime'] },
  { slug: 'comedy', name: 'Comedy', hue: 50, parent: false, aliases: ['funny', 'jokes', 'hilarious'] },
  { slug: 'sports', name: 'Sports', hue: 120, parent: false, aliases: ['soccer', 'football', 'basketball', 'baseball', 'practice'] },
  { slug: 'music', name: 'Music', hue: 280, parent: false, aliases: ['songs', 'lullaby', 'lullabies'] },
  { slug: 'health', name: 'Health', hue: 170, parent: false, aliases: ['doctor', 'pediatrician', 'sick', 'fever', 'mental health', 'postpartum', 'sleep'] },
  { slug: 'science', name: 'Science', hue: 190, parent: false, aliases: ['research', 'study', 'studies'] },
  { slug: 'career', name: 'Career', hue: 225, parent: false, aliases: ['job', 'jobs', 'work', 'boss', 'maternity leave', 'paternity leave'] },
  { slug: 'parenting', name: 'Parenting', hue: 20, parent: false, aliases: [] },
  { slug: 'faith', name: 'Faith', hue: 45, parent: false, aliases: ['church', 'religion', 'prayer', 'spirituality'] },
  { slug: 'gaming', name: 'Gaming', hue: 265, parent: false, aliases: ['games', 'video games', 'fortnite', 'minecraft'] },
  { slug: 'food', name: 'Food', hue: 15, parent: false, aliases: ['picky eater', 'picky eaters', 'cooking', 'recipes', 'snacks', 'dinner', 'lunch'] },
  { slug: 'travel', name: 'Travel', hue: 180, parent: false, aliases: ['trip', 'trips', 'vacation', 'road trip', 'flight', 'flights'] },
  { slug: 'learning', name: 'Learning', hue: 200, parent: false, aliases: ['school', 'homework', 'teacher', 'reading', 'books'] },
  { slug: 'news', name: 'News', hue: 230, parent: false, aliases: ['current events', 'headlines'] },
] as const satisfies readonly Tag[];

export type TagSlug = (typeof TAGS)[number]['slug'];

const tagBySlug = new Map<string, Tag>(TAGS.map((t) => [t.slug, t]));

export function getTag(slug: string | null | undefined): Tag | undefined {
  return slug ? tagBySlug.get(slug) : undefined;
}

export function isTagSlug(value: string): value is TagSlug {
  return tagBySlug.has(value);
}

/** Resolve a word ("toddler", "Dads") to a tag. */
export function matchTag(input: string): Tag | undefined {
  return matchIn(TAGS, input);
}

/** Known tags only, lower-cased, no repeats, in order, at most MAX_TAGS (what the database keeps). */
export function cleanTags(input: readonly (string | null | undefined)[] | null | undefined): TagSlug[] {
  const out: TagSlug[] = [];
  for (const raw of input ?? []) {
    const t = (raw ?? '').trim().toLowerCase();
    if (isTagSlug(t) && !out.includes(t)) out.push(t);
    if (out.length === MAX_TAGS) break;
  }
  return out;
}

/** "#Toddlers" */
export function tagLabel(slug: string): string {
  return `#${getTag(slug)?.name ?? slug}`;
}

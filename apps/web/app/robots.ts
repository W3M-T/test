import type { MetadataRoute } from 'next';
import { absoluteUrl } from '@/lib/seo';

/** Private surfaces stay out of every index; everything public is open to search and AI crawlers. */
const PRIVATE = ['/api/', '/mod', '/admin', '/account/', '/auth/', '/login', '/signup', '/forgot-password', '/reset-password', '/record', '/link'];

/** Named so the intent is explicit: search, answer engines and AI assistants are welcome. */
const AI_CRAWLERS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User',
  'ClaudeBot', 'Claude-SearchBot', 'Claude-User',
  'PerplexityBot', 'Perplexity-User',
  'Google-Extended', 'Applebot', 'Applebot-Extended',
  'Bingbot', 'DuckAssistBot', 'meta-externalagent', 'CCBot', 'Amazonbot', 'MistralAI-User',
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: '*', allow: '/', disallow: PRIVATE },
      { userAgent: AI_CRAWLERS, allow: '/', disallow: PRIVATE },
    ],
    sitemap: absoluteUrl('/sitemap.xml'),
    host: absoluteUrl(),
  };
}

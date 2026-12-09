import type { MetadataRoute } from 'next';
import { HUB_PATH, MARKETING_PAGES } from '@/lib/marketing';
import { absoluteUrl } from '@/lib/seo';
import { getReadStore } from '@/lib/store';

export const revalidate = 3600;

const LAUNCH = '2026-12-04';
/** Home and hub last changed: they link the roundups and the newer comparisons. */
const PARENTS = '2026-12-09';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const fixed: MetadataRoute.Sitemap = [
    { url: absoluteUrl('/'), lastModified: PARENTS, changeFrequency: 'daily', priority: 1 },
    { url: absoluteUrl('/listen'), lastModified: LAUNCH, changeFrequency: 'hourly', priority: 0.9 },
    { url: absoluteUrl(HUB_PATH), lastModified: PARENTS, changeFrequency: 'weekly', priority: 0.9 },
    ...MARKETING_PAGES.map((p) => ({ url: absoluteUrl(p.path), lastModified: p.updated, changeFrequency: 'monthly' as const, priority: 0.8 })),
    ...['/guidelines', '/safety', '/support', '/privacy', '/terms'].map((path) => ({
      url: absoluteUrl(path), lastModified: LAUNCH, changeFrequency: 'yearly' as const, priority: 0.3,
    })),
  ];

  // Public pods and their authors: each share page has its own title, transcript and audio.
  const pods = await getReadStore().feed({ mode: 'trending', limit: 200 }).catch(() => []);
  const authors = new Map<string, string>();
  const podEntries: MetadataRoute.Sitemap = pods.map((b) => {
    if (b.author.handle && !b.is_anonymous) authors.set(b.author.handle, b.created_at);
    return { url: absoluteUrl(`/b/${b.id}`), lastModified: b.created_at, changeFrequency: 'weekly', priority: 0.6 };
  });
  const profileEntries: MetadataRoute.Sitemap = [...authors].map(([handle, at]) => ({
    url: absoluteUrl(`/@${handle}`), lastModified: at, changeFrequency: 'daily', priority: 0.5,
  }));

  return [...fixed, ...podEntries, ...profileEntries];
}

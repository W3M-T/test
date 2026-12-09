import { BRAND } from '@poddn/core';
import type { Metadata } from 'next';
import { publicEnv } from '@/lib/env';
import { HUB_PATH, type MarketingPage } from '@/lib/marketing';

/** One-sentence definition used for the homepage, JSON-LD and llms.txt. */
export const SITE_DESCRIPTION =
  'Poddn is a voice network for every kind of parent. Moms, dads, grandparents, step-parents, foster parents and guardians share short pods. No camera, ever.';

/** Who Poddn is for (schema.org audience). */
export const AUDIENCE = 'Parents of every kind: moms, dads, grandparents, step-parents, single parents, foster and adoptive parents, guardians and kinship carers';

export function absoluteUrl(path = '/'): string {
  return `${publicEnv().siteUrl}${path === '/' ? '' : path}`;
}

export function marketingMetadata(p: MarketingPage): Metadata {
  return {
    title: p.title.includes(BRAND.name) ? { absolute: p.title } : p.title,
    description: p.description,
    keywords: p.keywords,
    alternates: { canonical: p.path },
    openGraph: { type: 'article', url: p.path, title: p.title, description: p.description, siteName: BRAND.name, modifiedTime: p.updated },
    twitter: { card: 'summary_large_image', title: p.title, description: p.description },
  };
}

const publisher = () => ({ '@type': 'Organization', '@id': `${absoluteUrl()}/#org`, name: BRAND.name, url: absoluteUrl() });

export function organizationJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${absoluteUrl()}/#org`,
        name: BRAND.name,
        url: absoluteUrl(),
        logo: absoluteUrl('/icon-512.png'),
        slogan: BRAND.tagline,
        description: SITE_DESCRIPTION,
      },
      {
        '@type': 'WebSite',
        '@id': `${absoluteUrl()}/#website`,
        name: BRAND.name,
        url: absoluteUrl(),
        description: SITE_DESCRIPTION,
        publisher: { '@id': `${absoluteUrl()}/#org` },
        inLanguage: 'en',
      },
    ],
  };
}

export function homeJsonLd() {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: BRAND.name,
    url: absoluteUrl(),
    description: SITE_DESCRIPTION,
    applicationCategory: 'SocialNetworkingApplication',
    operatingSystem: 'Web',
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    audience: { '@type': 'Audience', audienceType: AUDIENCE },
    publisher: publisher(),
  };
}

export function marketingJsonLd(p: MarketingPage, hubName: string) {
  const url = absoluteUrl(p.path);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        '@id': `${url}#article`,
        headline: p.title,
        description: p.description,
        abstract: p.answer,
        url,
        mainEntityOfPage: url,
        image: absoluteUrl(`${p.path}/opengraph-image`),
        dateModified: p.updated,
        datePublished: p.updated,
        inLanguage: 'en',
        keywords: p.keywords.join(', '),
        author: publisher(),
        publisher: publisher(),
      },
      {
        '@type': 'FAQPage',
        '@id': `${url}#faq`,
        mainEntity: p.faq.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
      },
      breadcrumbs([
        ['Home', '/'],
        [hubName, HUB_PATH],
        [p.nav, p.path],
      ]),
    ],
  };
}

export function breadcrumbs(items: [string, string][]) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: absoluteUrl(path) })),
  };
}

export function itemListJsonLd(name: string, pages: MarketingPage[]) {
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name,
    itemListElement: pages.map((p, i) => ({ '@type': 'ListItem', position: i + 1, url: absoluteUrl(p.path), name: p.title })),
  };
}

/**
 * A profile page: the person, and (as sameAs) the website and socials they list, so search
 * engines can tie @handle on Poddn to the same person elsewhere. Pass only checked links
 * (profileLinks from @poddn/core).
 */
export function profileJsonLd(p: { handle: string; bio: string | null; avatar_url: string | null; created_at: string; follower_count: number; blurb_count: number }, sameAs: string[]) {
  const url = absoluteUrl(`/@${p.handle}`);
  return {
    '@context': 'https://schema.org',
    '@type': 'ProfilePage',
    '@id': url,
    url,
    dateCreated: p.created_at,
    isPartOf: { '@type': 'WebSite', '@id': `${absoluteUrl()}/#website`, name: BRAND.name, url: absoluteUrl() },
    mainEntity: {
      '@type': 'Person',
      '@id': `${url}#person`,
      name: `@${p.handle}`,
      alternateName: p.handle,
      url,
      description: p.bio ?? undefined,
      image: p.avatar_url ?? undefined,
      sameAs: sameAs.length ? sameAs : undefined,
      interactionStatistic: { '@type': 'InteractionCounter', interactionType: 'https://schema.org/FollowAction', userInteractionCount: p.follower_count },
      agentInteractionStatistic: { '@type': 'InteractionCounter', interactionType: 'https://schema.org/WriteAction', userInteractionCount: p.blurb_count },
    },
  };
}

/** A pod's share page: the post, its author, and the audio with its transcript. */
export function podJsonLd(b: { id: string; title: string | null; transcript: string | null; created_at: string; duration_ms: number; is_anonymous: boolean; author: { handle: string | null } }, audioUrl: string | null) {
  const url = absoluteUrl(`/b/${b.id}`);
  const author = b.is_anonymous || !b.author.handle
    ? { '@type': 'Person', name: 'Anonymous' }
    : { '@type': 'Person', name: `@${b.author.handle}`, url: absoluteUrl(`/@${b.author.handle}`) };
  return {
    '@context': 'https://schema.org',
    '@type': 'SocialMediaPosting',
    '@id': url,
    url,
    headline: b.title ?? b.transcript?.slice(0, 110) ?? `A pod on ${BRAND.name}`,
    articleBody: b.transcript ?? undefined,
    datePublished: b.created_at,
    author,
    publisher: publisher(),
    sharedContent: audioUrl
      ? { '@type': 'AudioObject', contentUrl: audioUrl, encodingFormat: 'audio/mp4', duration: `PT${Math.max(1, Math.round(b.duration_ms / 1000))}S`, transcript: b.transcript ?? undefined }
      : undefined,
  };
}

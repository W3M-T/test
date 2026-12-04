import { brandHue } from '@poddn/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRightIcon } from '@/components/Icons';
import { JsonLd } from '@/components/JsonLd';
import { HUB_NAME, MarketingCtas } from '@/components/marketing/MarketingView';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';
import { GROUP_LABELS, HUB_PATH, MARKETING_PAGES, pagesIn, type Group } from '@/lib/marketing';
import { breadcrumbs, itemListJsonLd, SITE_DESCRIPTION } from '@/lib/seo';

const TITLE = 'Why Poddn: vs. Podcasts, TikTok, X and Clubhouse';
const DESCRIPTION = 'The case for Poddn, voice-first social for people with opinions. Head-to-head comparisons, who it’s for, and why micro-podcasting works now.';

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: HUB_PATH },
  openGraph: { type: 'website', url: HUB_PATH, title: TITLE, description: DESCRIPTION },
  twitter: { card: 'summary_large_image', title: TITLE, description: DESCRIPTION },
};

const GROUPS: Group[] = ['vs', 'why', 'for'];

export default function WhyPoddn() {
  return (
    <>
      <SiteHeader />
      <main className="m-page">
        <JsonLd data={itemListJsonLd(HUB_NAME, MARKETING_PAGES)} />
        <JsonLd data={{ '@context': 'https://schema.org', ...breadcrumbs([['Home', '/'], [HUB_NAME, HUB_PATH]]) }} />
        <section className="m-hero">
          <Aurora hue={brandHue} />
          <div className="container m-hero-grid solo">
            <div>
              <span className="eyebrow">{HUB_NAME}</span>
              <h1>The case for <em>speaking your mind.</em></h1>
              <p className="lead">Why voice beats video and text. Why short beats long. Why now. Pick your angle.</p>
              <MarketingCtas />
            </div>
          </div>
        </section>
        <div className="container m-body">
          <aside className="m-answer" aria-label="The short answer">
            <span className="eyebrow">The short answer</span>
            <p>{SITE_DESCRIPTION} No camera, no editing, and reach is earned per pod, not per follower.</p>
          </aside>
          {GROUPS.map((g) => (
            <section className="m-block" key={g}>
              <h2>{GROUP_LABELS[g]}</h2>
              <div className="m-related">
                {pagesIn(g).map((p) => (
                  <Link key={p.path} href={p.path} className="m-card">
                    <span className="eyebrow">{p.eyebrow}</span>
                    <b>{p.h1[0]} {p.h1[1]}</b>
                    <span className="desc">{p.description}</span>
                    <span className="go">Read <ArrowRightIcon size={16} /></span>
                  </Link>
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

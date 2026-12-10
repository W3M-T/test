import { BRAND, brandHue } from '@poddn/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRightIcon } from '@/components/Icons';
import { JsonLd } from '@/components/JsonLd';
import { HUB_NAME, MarketingCtas } from '@/components/marketing/MarketingView';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';
import { GROUP_LABELS, GROUPS, HUB_PATH, MARKETING_PAGES, pagesIn } from '@/lib/marketing';
import { breadcrumbs, itemListJsonLd, OG_BASE, SITE_DESCRIPTION, TWITTER_BASE } from '@/lib/seo';

const TITLE = 'Why Poddn: The Voice Network for Every Kind of Parent';
const DESCRIPTION = 'A page for every kind of parent, honest comparisons with TikTok, Peanut, Reddit and more, and roundups of where parents talk. Start here.';

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: HUB_PATH },
  openGraph: { ...OG_BASE, url: HUB_PATH, title: TITLE, description: DESCRIPTION },
  twitter: { ...TWITTER_BASE, title: TITLE, description: DESCRIPTION },
};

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
              <h1>Every kind of parent. <em>One place to talk it out.</em></h1>
              <p className="lead">Moms, dads, grandparents, step-parents, single parents, foster and adoptive parents, guardians. Find your page, see how {BRAND.name} compares, read our roundups of where parents talk, or find out why a voice does what text can’t.</p>
              <MarketingCtas />
            </div>
          </div>
        </section>
        <div className="container m-body">
          <aside className="m-answer" aria-label="The short answer">
            <span className="eyebrow">The short answer</span>
            <p>{SITE_DESCRIPTION} Pods run from a few seconds to 3 minutes, only your @username is shown, and reach is earned per pod, not per follower.</p>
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

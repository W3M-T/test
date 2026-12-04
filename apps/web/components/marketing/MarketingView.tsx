import { BRAND, brandHue } from '@poddn/core';
import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import { ArrowRightIcon } from '@/components/Icons';
import { JsonLd } from '@/components/JsonLd';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';
import { HUB_PATH, marketingPage, type Block, type MarketingPage, type PhotoKey } from '@/lib/marketing';
import { marketingJsonLd } from '@/lib/seo';
import heard from '@/public/landing/heard.jpg';
import take from '@/public/landing/take.jpg';
import thoughts from '@/public/landing/thoughts.jpg';
import carpenter from '@/public/pages/carpenter.jpg';
import fan from '@/public/pages/fan.jpg';
import founder from '@/public/pages/founder.jpg';
import glasses from '@/public/pages/glasses.jpg';
import hoodie from '@/public/pages/hoodie.jpg';
import kitchen from '@/public/pages/kitchen.jpg';
import nurse from '@/public/pages/nurse.jpg';

const PHOTOS: Record<PhotoKey, StaticImageData> = { heard, take, thoughts, carpenter, fan, founder, glasses, hoodie, kitchen, nurse };

export const HUB_NAME = `Why ${BRAND.name}`;

export function MarketingCtas({ primary = 'Claim your @name' }: { primary?: string }) {
  return (
    <div className="ctas">
      <Link href="/signup" className="btn btn-primary">{primary} <ArrowRightIcon size={18} /></Link>
      <Link href="/listen" className="btn btn-glass">Hear it first</Link>
    </div>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.type) {
    case 'compare':
      return (
        <section className="m-block">
          <h2>{block.title}</h2>
          <div className="m-compare" role="region" aria-label={`${BRAND.name} compared with ${block.them}`} tabIndex={0}>
            <table>
              <thead>
                <tr><th scope="col"><span className="sr-only">Feature</span></th><th scope="col" className="us">{BRAND.name}</th><th scope="col">{block.them}</th></tr>
              </thead>
              <tbody>
                {block.rows.map(([k, us, them]) => (
                  <tr key={k}><th scope="row">{k}</th><td className="us">{us}</td><td>{them}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      );
    case 'points':
      return (
        <section className="m-block">
          {block.eyebrow && <span className="eyebrow">{block.eyebrow}</span>}
          <h2>{block.title}</h2>
          <div className={`m-points n${block.items.length}`}>
            {block.items.map(([t, d]) => (
              <div className="m-point" key={t}><h3>{t}</h3><p>{d}</p></div>
            ))}
          </div>
        </section>
      );
    case 'ranked':
      return (
        <section className="m-block">
          <h2>{block.title}</h2>
          <ol className="m-ranked">
            {block.items.map(([t, d], i) => (
              <li key={t}><span className="n" aria-hidden>{String(i + 1).padStart(2, '0')}</span><div><h3>{t}</h3><p>{d}</p></div></li>
            ))}
          </ol>
        </section>
      );
    case 'story':
      return (
        <section className="m-block m-story">
          <h2>{block.title}</h2>
          {block.paras.map((p) => <p key={p}>{p}</p>)}
        </section>
      );
    case 'line':
      return <p className="m-line">{block.text} <em>{block.em}</em></p>;
  }
}

export function MarketingView({ page }: { page: MarketingPage }) {
  const related = page.related.map(marketingPage).filter((p): p is MarketingPage => !!p);
  const photo = page.photo ? PHOTOS[page.photo.key] : null;
  return (
    <>
      <SiteHeader />
      <main className="m-page">
        <JsonLd data={marketingJsonLd(page, HUB_NAME)} />
        <section className="m-hero">
          <Aurora hue={brandHue} />
          <div className={`container m-hero-grid${photo ? '' : ' solo'}`}>
            <div>
              <nav className="crumbs" aria-label="Breadcrumb">
                <Link href="/">Home</Link><span aria-hidden>/</span><Link href={HUB_PATH}>{HUB_NAME}</Link><span aria-hidden>/</span><span aria-current="page">{page.nav}</span>
              </nav>
              <span className="eyebrow">{page.eyebrow}</span>
              <h1>{page.h1[0]} <em>{page.h1[1]}</em></h1>
              <p className="lead">{page.lead}</p>
              <MarketingCtas />
            </div>
            {photo && page.photo && (
              <div className="l-photo">
                <Image src={photo} alt={page.photo.alt} fill preload sizes="(max-width: 960px) 100vw, 520px" placeholder="blur" style={{ objectFit: 'cover', objectPosition: page.photo.position }} />
              </div>
            )}
          </div>
        </section>

        <div className="container m-body">
          <aside className="m-answer" aria-label="The short answer">
            <span className="eyebrow">The short answer</span>
            <p>{page.answer}</p>
          </aside>

          {page.blocks.map((b, i) => <BlockView key={i} block={b} />)}

          <section className="m-block">
            <h2>Questions, answered</h2>
            <div className="m-faq">
              {page.faq.map(([q, a]) => (
                <div key={q}><h3>{q}</h3><p>{a}</p></div>
              ))}
            </div>
          </section>

          {related.length > 0 && (
            <nav className="m-block" aria-label="Keep reading">
              <h2>Keep reading</h2>
              <div className="m-related">
                {related.map((r) => (
                  <Link key={r.path} href={r.path} className="m-card">
                    <span className="eyebrow">{r.eyebrow}</span>
                    <b>{r.h1[0]} {r.h1[1]}</b>
                    <span className="go">Read <ArrowRightIcon size={16} /></span>
                  </Link>
                ))}
              </div>
            </nav>
          )}

          <div className="l-cta m-cta">
            <div className="copy">
              <span className="eyebrow">Your turn</span>
              <h2><em>{BRAND.tagline}</em></h2>
              <p className="sub">Claim your @name before someone else does.</p>
              <MarketingCtas />
            </div>
          </div>

          <p className="m-meta">
            Updated {new Date(`${page.updated}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })}
            {page.them && <> · {page.them} {page.them.includes(' and ') ? 'are trademarks of their respective owners' : 'is a trademark of its owner'}. {BRAND.name} is not affiliated with or endorsed by them; comparisons reflect publicly available features at the time of writing.</>}
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

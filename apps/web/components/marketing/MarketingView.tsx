import { BRAND, brandHue, SUPPORT_EMAIL, tagLabel } from '@poddn/core';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRightIcon } from '@/components/Icons';
import { JsonLd } from '@/components/JsonLd';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';
import { HUB_PATH, marketingPage, richParts, type Block, type MarketingPage, type Pick } from '@/lib/marketing';
import { marketingJsonLd } from '@/lib/seo';
import { PHOTOS } from './photos';

export const HUB_NAME = `Why ${BRAND.name}`;

export function MarketingCtas({ primary = 'Join free' }: { primary?: string }) {
  return (
    <div className="ctas">
      <Link href="/signup" className="btn btn-primary">{primary} <ArrowRightIcon size={18} /></Link>
      <Link href="/listen" className="btn btn-glass">Start listening</Link>
    </div>
  );
}

/** "Hear #Moms" links into the feed, filtered to the page's parent tags. */
function TagLinks({ tags }: { tags: string[] }) {
  return (
    <nav className="l-compare m-tags" aria-label="Hear pods">
      <span>Hear it now:</span>
      {tags.map((t) => <Link key={t} href={`/listen?tag=${t}`} className="pill">{tagLabel(t)}</Link>)}
    </nav>
  );
}

/** Rich text: `[label](/path)` links (site paths stay in the app, others open in a new tab) and `**bold**`. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {richParts(text).map((p, i) =>
        p.href ? (
          p.href.startsWith('/') ? <Link key={i} href={p.href}>{p.text}</Link> : <a key={i} href={p.href} target="_blank" rel="noopener noreferrer">{p.text}</a>
        ) : p.bold ? <strong key={i}>{p.text}</strong> : p.text,
      )}
    </>
  );
}

const fullDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });

/** One roundup entry: what it is, what it's good at, where it falls short, the facts. */
function PickView({ pick, n }: { pick: Pick; n: number }) {
  return (
    <li className={`m-pick${pick.us ? ' us' : ''}`} id={pick.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}>
      <div className="m-pick-head">
        <span className="n" aria-hidden>{String(n).padStart(2, '0')}</span>
        <div>
          <h3>{pick.name}{pick.us && <span className="pill">Ours</span>}</h3>
          <p className="best">{pick.best}</p>
        </div>
      </div>
      {pick.body.map((p) => <p key={p}><Rich text={p} /></p>)}
      <div className="m-pick-cols">
        <div>
          <h4>What’s good</h4>
          <ul className="good">{pick.good.map((g) => <li key={g}>{g}</li>)}</ul>
        </div>
        <div>
          <h4>What’s not</h4>
          <ul className="weak">{pick.weak.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      </div>
      <dl className="m-pick-facts">
        {pick.facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
      </dl>
      {pick.us
        ? <Link href="/listen" className="l-link">Hear it for yourself <ArrowRightIcon size={16} /></Link>
        : pick.url && <a href={pick.url} className="l-link" target="_blank" rel="noopener noreferrer">Visit {pick.name} <ArrowRightIcon size={16} /></a>}
    </li>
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
    case 'prose':
      return (
        <section className="m-block m-prose">
          {block.eyebrow && <span className="eyebrow">{block.eyebrow}</span>}
          <h2>{block.title}</h2>
          {block.paras.map((p) => <p key={p}><Rich text={p} /></p>)}
        </section>
      );
    case 'picks':
      return (
        <section className="m-block">
          <h2>{block.title}</h2>
          {block.intro && <p className="m-intro"><Rich text={block.intro} /></p>}
          <ol className="m-picks">
            {block.items.map((it, i) => <PickView key={it.name} pick={it} n={i + 1} />)}
          </ol>
        </section>
      );
    case 'matrix':
      return (
        <section className="m-block">
          <h2>{block.title}</h2>
          <div className="m-compare m-matrix" role="region" aria-label={block.title} tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {block.cols.map((c, i) => (
                    <th key={i} scope="col" className={i === 1 ? 'us' : undefined}>{c || <span className="sr-only">Feature</span>}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map(([k, ...cells]) => (
                  <tr key={k}><th scope="row">{k}</th>{cells.map((c, i) => <td key={i} className={i === 0 ? 'us' : undefined}>{c}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          {block.note && <p className="m-note"><Rich text={block.note} /></p>}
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
              {page.tags?.length ? <TagLinks tags={page.tags} /> : null}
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

          {page.byline && (
            <p className="m-byline">
              <span>By {page.byline} · <time dateTime={page.updated}>Updated {fullDate(page.updated)}</time></span>
              {page.disclosure && <span className="disclosure">{page.disclosure}</span>}
            </p>
          )}

          {page.blocks.map((b, i) => <BlockView key={i} block={b} />)}

          <section className="m-block">
            <h2>Questions, answered</h2>
            <div className="m-faq">
              {page.faq.map(([q, a]) => (
                <div key={q}><h3>{q}</h3><p>{a}</p></div>
              ))}
            </div>
          </section>

          {page.sources?.length ? (
            <section className="m-block m-sources">
              <h2>{page.cites === 'research' ? 'Where the research comes from' : 'Where the facts come from'}</h2>
              {page.cites === 'research' ? (
                <p>
                  These are the studies and surveys this page describes{page.checked ? `, last read on ${page.checked}` : ''}. We’ve said what each one found as plainly as we can, and where it’s small or narrow. If we’ve got one wrong, tell us at{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> and we’ll fix it.
                </p>
              ) : (
                <p>
                  What we say about other products comes from their own listings and sites{page.checked ? `, last checked on ${page.checked}` : ''}. Apps change, so if something here is out of date, tell us at{' '}
                  <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> and we’ll fix it.
                </p>
              )}
              <ul>
                {page.sources.map(([label, url]) => <li key={url}><a href={url} target="_blank" rel="noopener noreferrer">{label}</a></li>)}
              </ul>
            </section>
          ) : null}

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
              <p className="sub">Free to join. Only your @username is shown, and there’s no camera, ever.</p>
              <MarketingCtas />
            </div>
          </div>

          <p className="m-meta">
            <time dateTime={page.updated}>Updated {fullDate(page.updated)}</time>
            {page.them && <> · {page.them} {page.them.includes(' and ') ? 'are trademarks of their respective owners' : 'is a trademark of its owner'}. {BRAND.name} is not affiliated with or endorsed by them; comparisons reflect publicly available features at the time of writing.</>}
          </p>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

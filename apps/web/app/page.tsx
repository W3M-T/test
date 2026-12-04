import { BRAND, brandHue, type BlurbCard } from '@poddn/core';
import type { Metadata } from 'next';
import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import { BlurbStage } from '@/components/BlurbStage';
import { ArrowRightIcon, EarbudsIcon, GlassesIcon, HeadsetIcon, SpeakerIcon } from '@/components/Icons';
import { JsonLd } from '@/components/JsonLd';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';
import { demoBlurb } from '@/lib/demo-feed';
import { HUB_PATH, pagesIn } from '@/lib/marketing';
import { homeJsonLd, SITE_DESCRIPTION } from '@/lib/seo';
import heardPhoto from '@/public/landing/heard.jpg';
import takePhoto from '@/public/landing/take.jpg';
import thoughtsPhoto from '@/public/landing/thoughts.jpg';

const HOME_TITLE = `${BRAND.name}: Micro-Podcasting for Everyone. Say What You Think.`;

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: { url: '/', title: HOME_TITLE, description: SITE_DESCRIPTION },
  twitter: { title: HOME_TITLE, description: SITE_DESCRIPTION },
};

/** The landing card always plays the Poddn team's own recording (@poddn, demo blurb #13). */
const HERO_BLURB_ID = '00000000-0000-4000-9000-000000000013';

function heroBlurb(): BlurbCard | null {
  return demoBlurb(HERO_BLURB_ID);
}

const BEATS = [
  ['Hit record.', 'No camera. No script. No edit.'],
  ['Say it.', 'A quick thought or a full take. Your voice does the work.'],
  ['Get heard.', 'People answer with their own voice. A conversation, not a comment section.'],
] as const;

const BUTS = [
  ['I’ve got nothing to say.', 'You’ve had three opinions since breakfast.'],
  ['I hate my voice.', 'Everyone does. Everyone else likes it fine.'],
  ['Nobody will listen.', 'New voices get real listeners. Followers don’t decide who’s heard.'],
  ['I’ll sound dumb.', 'Raw beats polished. Nobody here wants a press release.'],
] as const;

function Photo({ src, alt, sizes, position }: { src: StaticImageData; alt: string; sizes: string; position?: string }) {
  return (
    <div className="l-photo">
      <Image src={src} alt={alt} fill sizes={sizes} placeholder="blur" style={{ objectFit: 'cover', objectPosition: position }} />
    </div>
  );
}

export default function Home() {
  const hero = heroBlurb();
  return (
    <>
      <SiteHeader />
      <main>
        <JsonLd data={homeJsonLd()} />
        <section className="hero">
          <Aurora hue={brandHue} />
          <div className="container hero-grid">
            <div>
              <span className="eyebrow">{BRAND.descriptor}</span>
              <h1><em>Everybody has an audience.</em></h1>
              <p className="lead">Say what you think. Real people hear it.</p>
              <div className="ctas">
                <Link href="/listen" className="btn btn-primary">Start listening <ArrowRightIcon size={18} /></Link>
                <Link href="/signup" className="btn btn-glass">Claim your @name</Link>
              </div>
            </div>
            {hero && <BlurbStage blurb={hero} badge="Tap play — this is a real pod" orbSize={190} />}
          </div>
        </section>

        <section className="l-sec" id="why">
          <div className="container l-split">
            <Photo src={thoughtsPhoto} alt="A woman on a night bus, lost in thought" sizes="(max-width: 960px) 100vw, 560px" />
            <div>
              <span className="eyebrow">Why speak your mind</span>
              <h2>Your best thoughts <em>die in your head.</em></h2>
              <p className="sub">In the car. In the shower. On the walk home. Then they’re gone.</p>
              <ul className="contrast">
                <li>Text gets skimmed.</li>
                <li>Video gets staged.</li>
                <li>Voice gets <b>felt.</b></li>
              </ul>
            </div>
          </div>
        </section>

        <section className="l-sec">
          <div className="container l-split flip">
            <Photo src={takePhoto} alt="A man recording a voice note on a rooftop, mid-sentence" sizes="(max-width: 960px) 100vw, 560px" position="center 30%" />
            <div>
              <span className="eyebrow">Why it matters</span>
              <h2>AI can make content. <em>It can’t have a take.</em></h2>
              <p className="sub">
                Scripts, edits, thumbnails — all free now. What’s scarce is someone who actually thought about it. That’s you.
              </p>
              <Link href="/signup" className="l-link">Say yours <ArrowRightIcon size={18} /></Link>
            </div>
          </div>
        </section>

        <section className="l-sec" id="how">
          <div className="container">
            <span className="eyebrow">How {BRAND.name} works</span>
            <h2>Hit record. Say it. <em>Get heard.</em></h2>
            <div className="beats">
              {BEATS.map(([title, body], i) => (
                <div className="beat" key={title}>
                  <span className="n">0{i + 1}</span>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              ))}
            </div>
            <p className="anywhere">
              Listen anywhere:
              <span><EarbudsIcon size={18} /> Earbuds</span>
              <span><GlassesIcon size={18} /> Glasses</span>
              <span><SpeakerIcon size={18} /> Alexa</span>
              <span><HeadsetIcon size={18} /> Quest</span>
            </p>
          </div>
        </section>

        <section className="l-sec">
          <div className="container">
            <span className="eyebrow">Still thinking “but…”</span>
            <h2>Every excuse, <em>answered.</em></h2>
            <div className="buts">
              {BUTS.map(([q, a]) => (
                <div className="but" key={q}>
                  <q>{q}</q>
                  <p>{a}</p>
                </div>
              ))}
            </div>
            <nav className="l-compare" aria-label="Compare Poddn">
              <span>How {BRAND.name} stacks up:</span>
              {pagesIn('vs').map((p) => <Link key={p.path} href={p.path} className="pill">{p.nav}</Link>)}
              <Link href={HUB_PATH} className="l-link">All the reasons <ArrowRightIcon size={16} /></Link>
            </nav>
          </div>
        </section>

        <div className="container">
          <div className="l-cta">
            <div className="copy">
              <span className="eyebrow">Your turn</span>
              <h2><em>{BRAND.tagline}</em></h2>
              <p className="sub">Claim your @name before someone else does.</p>
              <div className="ctas">
                <Link href="/signup" className="btn btn-primary">Claim your @name <ArrowRightIcon size={18} /></Link>
                <Link href="/listen" className="btn btn-glass">Start listening</Link>
              </div>
            </div>
            <Photo src={heardPhoto} alt="A woman walking at dusk with earbuds in, smiling at what she hears" sizes="(max-width: 860px) 100vw, 520px" position="center 25%" />
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

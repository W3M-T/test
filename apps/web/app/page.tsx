import { AppStoreBadge } from '@/components/AppStoreBadge';
import { ANON_DAILY_LIMIT, ANON_MIN_ACCOUNT_DAYS, ANON_MIN_AGE, BRAND, brandHue, getTopic, MAX_BLURB_MINUTES, MIN_AGE, TOPICS } from '@poddn/core';
import type { Metadata } from 'next';
import Image, { type StaticImageData } from 'next/image';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { ArrowRightIcon, EarbudsIcon, GlassesIcon, HeadsetIcon, SpeakerIcon } from '@/components/Icons';
import { JsonLd } from '@/components/JsonLd';
import { PHOTOS } from '@/components/marketing/photos';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';
import { HUB_PATH, marketingPageOrThrow, pagesIn } from '@/lib/marketing';
import { homeJsonLd, OG_BASE, SITE_DESCRIPTION, TWITTER_BASE } from '@/lib/seo';

const HOME_TITLE = `${BRAND.name}: The Voice-First Parenting Network. It Takes a Village.`;

export const metadata: Metadata = {
  title: { absolute: HOME_TITLE },
  description: SITE_DESCRIPTION,
  alternates: { canonical: '/' },
  openGraph: { ...OG_BASE, url: '/', title: HOME_TITLE, description: SITE_DESCRIPTION },
  twitter: { ...TWITTER_BASE, title: HOME_TITLE, description: SITE_DESCRIPTION },
};

/** Illustrative pods for the hero (labelled as examples on the page; not real posts). */
const EXAMPLE_PODS = [
  { topic: 'wins', who: 'An auntie', duration: '0:31', title: 'Took my nephew to his first day of school. He didn’t even look back.' },
  { topic: 'wins', who: 'A grandpa', duration: '0:28', title: 'My grandson read me a whole book over the phone tonight.' },
] as const;
const BARS = [0.3, 0.55, 0.85, 0.45, 0.7, 1, 0.5, 0.8, 0.35, 0.6, 0.95, 0.45, 0.7, 0.4, 0.85, 0.55, 0.3, 0.65, 0.9, 0.5, 0.75, 0.35, 0.6, 0.8, 0.45, 0.7, 0.3, 0.55];

/** Every kind of parent, each with its own page (lib/marketing.ts). */
const PARENTS: { path: string; label: string; line: string }[] = [
  { path: '/for/moms', label: 'Moms', line: 'From the pickup line to the 2am feed.' },
  { path: '/for/dads', label: 'Dads', line: 'The stuff that doesn’t get said at dinner.' },
  { path: '/for/grandparents', label: 'Grandparents', line: 'Raising the next generation, again.' },
  { path: '/for/step-parents', label: 'Step-parents', line: 'Blended families, real talk.' },
  { path: '/for/single-parents', label: 'Single parents', line: 'Solo, not alone.' },
  { path: '/for/foster-and-adoptive-parents', label: 'Foster & adoptive parents', line: 'Families made in lots of ways.' },
  { path: '/for/guardians', label: 'Guardians & kinship carers', line: 'Grandmas, aunties, big cousins. You stepped up.' },
];

/** The pages written for Black families, linked under the parents grid. */
const BLACK_FAMILY_PAGES = ['/for/black-parents', '/for/black-moms', '/for/black-dads'];

const STAGES = [['newborns', 'Newborns'], ['toddlers', 'Toddlers'], ['teens', 'Teens']] as const;

const CATEGORY_EXAMPLES: Record<string, string> = {
  venting: 'The car seat. The meltdown. The group chat that left you on read.',
  tips: 'Each one, teach one. The trick that finally got them to eat something green.',
  wins: 'First night in their own bed. Somebody should hear about it.',
  questions: 'Is it normal that she still won’t nap? Ask, and parents answer.',
  funny: 'What the four-year-old told the pastor. You had to be there. Now everyone is.',
};

const BEATS = [
  ['Press record.', 'No camera. No script. No edit. Your phone’s mic is plenty.'],
  ['Say it.', `Vent, share a tip, celebrate a win, ask a question or tell the funny one. A few seconds to ${MAX_BLURB_MINUTES} minutes.`],
  ['Hear back.', 'Parents answer with their own voice. Call and response, the way we’ve always done it. Share any pod as a captioned video.'],
] as const;

const BUTS = [
  ['I don’t have time.', 'A pod takes a minute. Record it in the pickup line.'],
  ['I hate my voice.', 'Everyone does. Everyone else likes it fine.'],
  ['My stuff is too small.', 'Somebody out there needs to hear their kid does that too.'],
  ['I don’t want my kids online.', 'Neither do we. There’s no camera, and you never have to say their names.'],
] as const;

function Photo({ src, alt, sizes, position, preload }: { src: StaticImageData; alt: string; sizes: string; position?: string; preload?: boolean }) {
  return (
    <div className="l-photo">
      <Image src={src} alt={alt} fill sizes={sizes} placeholder="blur" preload={preload} style={{ objectFit: 'cover', objectPosition: position }} />
    </div>
  );
}

function ExamplePod({ topic, who, duration, title }: (typeof EXAMPLE_PODS)[number]) {
  const t = getTopic(topic);
  return (
    <div className="l-pod" style={{ '--h': t?.hue ?? brandHue } as CSSProperties}>
      <div className="meta"><span className="chip">{t?.name}</span><span>{who} · {duration}</span></div>
      <q>{title}</q>
      <div className="bars" aria-hidden>{BARS.map((b, i) => <i key={i} style={{ height: `${Math.round(b * 100)}%` }} />)}</div>
    </div>
  );
}

export default function Home() {
  return (
    <>
      <SiteHeader />
      <main>
        <JsonLd data={homeJsonLd()} />
        <section className="hero">
          <Aurora hue={brandHue} />
          <div className="container hero-grid">
            <div>
              <span className="eyebrow">The voice-first parenting network</span>
              <h1>It takes a village. <em>Here’s&nbsp;yours.</em></h1>
              <p className="lead">
                Moms, dads, grandmas, granddads, aunties, uncles: everybody raising our kids. Press record, say what’s on your heart, and hear back from parents who’ve been there.
              </p>
              <div className="ctas">
                <Link href="/signup" className="btn btn-primary">Join the village <ArrowRightIcon size={18} /></Link>
                <Link href="/listen" className="btn btn-glass">Start listening</Link>
              </div>
              <AppStoreBadge className="l-store" />
              <p className="l-promise">No camera, ever. Your kids stay off screen.</p>
            </div>
            <div className="l-hero-visual">
              <Photo src={PHOTOS.night} alt="A tired mom sitting on the kitchen floor at night, smiling as she records a voice note on her phone" sizes="(max-width: 960px) 100vw, 520px" preload />
              <div className="l-pods">
                <span className="label">What parents post (examples)</span>
                {EXAMPLE_PODS.map((p) => <ExamplePod key={p.title} {...p} />)}
              </div>
            </div>
          </div>
        </section>

        <section className="l-sec" id="parents">
          <div className="container">
            <span className="eyebrow">The whole village</span>
            <h2>Everybody who helps raise a child. <em>Welcome.</em></h2>
            <p className="sub">Every kind of parent belongs here, however you got here. Find the parents in the same spot as you.</p>
            <div className="l-parents">
              {PARENTS.map((p) => {
                const page = marketingPageOrThrow(p.path);
                return (
                  <Link key={p.path} href={p.path} className="l-parent">
                    {page.photo && (
                      <Image src={PHOTOS[page.photo.key]} alt="" fill sizes="(max-width: 1000px) 50vw, 300px" placeholder="blur" style={{ objectFit: 'cover', objectPosition: page.photo.position }} />
                    )}
                    <span className="txt"><b>{p.label}</b><span>{p.line}</span></span>
                  </Link>
                );
              })}
              <Link href="/signup" className="l-parent you">
                <span className="txt">
                  <b>And you</b>
                  <span>Aunties, uncles, godparents, play cousins: if you help raise a child, you’re family here.</span>
                  <span className="go">Join free <ArrowRightIcon size={16} /></span>
                </span>
              </Link>
            </div>
            <nav className="l-compare" aria-label="Pods by kids’ age">
              <span>Or by age:</span>
              {STAGES.map(([slug, name]) => <Link key={slug} href={`/listen?tag=${slug}`} className="pill">#{name}</Link>)}
            </nav>
            <nav className="l-compare" aria-label="For Black families">
              <span>Made with Black families in mind:</span>
              {BLACK_FAMILY_PAGES.map((path) => <Link key={path} href={path} className="pill">{marketingPageOrThrow(path).nav}</Link>)}
            </nav>
          </div>
        </section>

        <section className="l-sec">
          <div className="container">
            <span className="eyebrow">Five ways in</span>
            <h2>Vent. Share. Celebrate. Ask. <em>Laugh.</em></h2>
            <p className="sub">Every pod goes in one category, so you can hear exactly what you need right now.</p>
            <div className="l-cats">
              {TOPICS.map((t) => (
                <Link key={t.slug} href={`/listen?topic=${t.slug}`} className="l-cat" style={{ '--h': t.hue } as CSSProperties}>
                  <h3>{t.name}</h3>
                  <span className="hint">{t.hint}</span>
                  <p>{CATEGORY_EXAMPLES[t.slug]}</p>
                  <span className="go">Hear {t.slug === 'funny' ? 'something funny' : t.name.toLowerCase()} <ArrowRightIcon size={16} /></span>
                </Link>
              ))}
            </div>
          </div>
        </section>

        <section className="l-sec">
          <div className="container l-split">
            <Photo src={PHOTOS.stove} alt="A mom stirring a pot on the stove, talking into her phone to record a voice note" sizes="(max-width: 960px) 100vw, 560px" />
            <div>
              <span className="eyebrow">Hands full, ears free</span>
              <h2>Parenting doesn’t leave <em>a hand free.</em></h2>
              <p className="sub">Pods play back to back like radio, so you can listen while you cook, drive, feed and fold.</p>
              <ul className="contrast">
                <li>Typing needs two hands.</li>
                <li>Video needs your kids on camera.</li>
                <li>Voice just needs <b>you.</b></li>
              </ul>
            </div>
          </div>
        </section>

        <section className="l-sec" id="how">
          <div className="container">
            <span className="eyebrow">How {BRAND.name} works</span>
            <h2>Press record. Say it. <em>Hear back.</em></h2>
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

        <section className="l-sec" id="safety">
          <div className="container l-split flip">
            <Photo src={PHOTOS.playground} alt="A mom on a playground bench with a coffee, speaking into her phone as a voice note, not filming" sizes="(max-width: 960px) 100vw, 560px" />
            <div>
              <span className="eyebrow">Safety and privacy</span>
              <h2>Your kids stay <em>off camera.</em></h2>
              <ul className="l-facts">
                <li><b>No camera, anywhere.</b> There’s nothing to film, so your kids never end up on screen.</li>
                <li><b>Usernames only.</b> Your real name is never shown. Just your @username.</li>
                <li><b>For grown-ups.</b> Accounts are for people {MIN_AGE} and older. {BRAND.name} isn’t made for kids.</li>
                <li><b>Anonymous when it’s heavy.</b> Adults {ANON_MIN_AGE}+ can post up to {ANON_DAILY_LIMIT} anonymous pods a day once their account is {ANON_MIN_ACCOUNT_DAYS} days old.</li>
                <li><b>Report or block anyone.</b> Reports go to our moderators, and child-safety reports jump the queue.</li>
              </ul>
              <Link href="/safety" className="l-link">How we keep it safe <ArrowRightIcon size={18} /></Link>
            </div>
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
              <span>How {BRAND.name} compares:</span>
              {pagesIn('vs').map((p) => <Link key={p.path} href={p.path} className="pill">{p.nav}</Link>)}
              <Link href={HUB_PATH} className="l-link">All the reasons <ArrowRightIcon size={16} /></Link>
            </nav>
            <nav className="l-compare l-guides" aria-label="Guides">
              <span>Guides:</span>
              <Link href="/what-is-poddn" className="pill">What is {BRAND.name}?</Link>
              {pagesIn('best').map((p) => <Link key={p.path} href={p.path} className="pill">{p.nav}</Link>)}
            </nav>
            <nav className="l-compare l-guides" aria-label="On the human voice">
              <span>On the human voice:</span>
              {pagesIn('voice').map((p) => <Link key={p.path} href={p.path} className="pill">{p.nav}</Link>)}
            </nav>
          </div>
        </section>

        <div className="container">
          <div className="l-cta">
            <div className="copy">
              <span className="eyebrow">Your turn</span>
              <h2>Pull up a chair. <em>Your village is talking.</em></h2>
              <p className="sub">Join free. Pick a username, and that’s all anyone sees.</p>
              <div className="ctas">
                <Link href="/signup" className="btn btn-primary">Join free <ArrowRightIcon size={18} /></Link>
                <Link href="/listen" className="btn btn-glass">Start listening</Link>
              </div>
              <AppStoreBadge className="l-store" />
            </div>
            <Photo src={PHOTOS.porch} alt="A grandmother on a porch swing at golden hour, smiling as she records a voice note" sizes="(max-width: 860px) 100vw, 520px" position="center 30%" />
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

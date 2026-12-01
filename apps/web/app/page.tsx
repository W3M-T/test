import { BRAND, KINDS, TIERS, formatDuration, type BlurbCard } from '@poddn/core';
import Link from 'next/link';
import { BlurbStage } from '@/components/BlurbStage';
import {
  ArrowRightIcon, EarbudsIcon, GlassesIcon, HeadsetIcon, MicIcon, ReplyIcon, SparkIcon, SpeakerIcon,
} from '@/components/Icons';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';
import { demoBlurb } from '@/lib/demo-feed';
import { getReadStore } from '@/lib/store';

export const revalidate = 300;

async function heroBlurb(): Promise<BlurbCard | null> {
  const fallback = demoBlurb('00000000-0000-4000-9000-000000000002');
  try {
    const store = getReadStore();
    if (store.mode === 'demo') return fallback;
    const [top] = await store.feed({ mode: 'trending', limit: 1 });
    return top ?? fallback;
  } catch {
    return fallback;
  }
}

const DEVICES = [
  { icon: GlassesIcon, title: 'Smart glasses', body: 'Phone stays in your pocket. Temple tap to pause, swipe for the next voice, say “like that” or “reply”.' },
  { icon: EarbudsIcon, title: 'Earbuds', body: 'The feed is your system playlist, so next/previous on any Bluetooth device moves through voices.' },
  { icon: SpeakerIcon, title: 'Alexa', body: '“Alexa, open Poddn.” Lean back, skip, like, follow and ask “who is this?” — all by voice.' },
  { icon: HeadsetIcon, title: 'VR headsets', body: 'Open Poddn in the Quest browser. Thumbstick to browse, trigger to like, A to pause.' },
];

const CONTROLS = [
  ['Next blurb', 'Swipe up', 'Next-track gesture', '“Alexa, next”', 'Thumbstick down / ↓'],
  ['Previous', 'Swipe down', 'Previous-track gesture', '“Alexa, previous”', 'Thumbstick up / ↑'],
  ['Play / pause', 'Tap', 'Tap', '“Alexa, pause / resume”', 'A button / Space'],
  ['Like', 'Double-tap / ♥', '“like that”', '“…tell Poddn I like this”', 'Trigger / L'],
  ['Who’s talking', 'On screen', '“who is this”', '“…ask Poddn who this is”', 'On screen'],
  ['Reply', 'Hold the mic', '“reply”', '“…leave a comment”', '—'],
];

export default async function Home() {
  const hero = await heroBlurb();
  return (
    <>
      <SiteHeader />
      <main>
        <section className="hero">
          <Aurora hue={300} />
          <div className="container hero-grid">
            <div>
              <span className="eyebrow">A social network for the spoken word</span>
              <h1>
                Everybody has a mic. <em>Everybody has an audience.</em>
              </h1>
              <p className="lead">
                {BRAND.name} is a feed of people talking. Short spoken thoughts you swipe through — no camera, no script,
                no editing. Built for smart glasses, earbuds, speakers and VR first.
              </p>
              <div className="ctas">
                <Link href="/listen" className="btn btn-primary">Start listening <ArrowRightIcon size={18} /></Link>
                <Link href="/link" className="btn btn-glass">Pair your glasses or Alexa</Link>
              </div>
              <div className="devices-row">
                <span><GlassesIcon size={18} /> Glasses</span>
                <span><EarbudsIcon size={18} /> Earbuds</span>
                <span><SpeakerIcon size={18} /> Alexa</span>
                <span><HeadsetIcon size={18} /> Quest</span>
              </div>
            </div>
            {hero && <BlurbStage blurb={hero} badge="Tap play — this is a real blurb" orbSize={210} />}
          </div>
        </section>

        <section className="section" id="devices">
          <div className="container">
            <span className="eyebrow">Built for your ears first</span>
            <h2>The screen is optional.</h2>
            <p className="sub">
              Every core action — listen, skip, like, save, follow, reply, record — works without looking at anything.
              Hardware buttons first, then voice, then touch.
            </p>
            <div className="grid-4">
              {DEVICES.map(({ icon: Icon, title, body }) => (
                <div className="feature" key={title}>
                  <div className="icon"><Icon size={24} /></div>
                  <h3>{title}</h3>
                  <p>{body}</p>
                </div>
              ))}
            </div>
            <div className="table-wrap">
              <table className="controls">
                <thead>
                  <tr><th>Action</th><th>Phone</th><th>Glasses / earbuds</th><th>Alexa</th><th>Quest (web)</th></tr>
                </thead>
                <tbody>
                  {CONTROLS.map((row) => (
                    <tr key={row[0]}>{row.map((c, i) => <td key={i}>{c}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="section" id="how">
          <div className="container">
            <span className="eyebrow">How it works</span>
            <h2>Hear something. Have a thought. Say it.</h2>
            <div className="grid-3">
              <div className="feature">
                <span className="step">01</span>
                <div className="icon"><SparkIcon size={24} /></div>
                <h3>Hear something interesting</h3>
                <p>For You mixes proven voices with brand-new ones. Live captions and transcripts let you read along or browse silently.</p>
              </div>
              <div className="feature">
                <span className="step">02</span>
                <div className="icon"><MicIcon size={24} /></div>
                <h3>Press record — or just say “reply”</h3>
                <p>Ninety seconds by default. Extended thoughts and deep dives are one tap away. Post anonymously if you need to.</p>
              </div>
              <div className="feature">
                <span className="step">03</span>
                <div className="icon"><ReplyIcon size={24} /></div>
                <h3>Conversations branch</h3>
                <p>Replies are voices too. One thought can grow into a conversation with hundreds of people — duets go straight to the feed.</p>
              </div>
            </div>
            <div className="formats">
              {Object.values(KINDS).map((k) => (
                <div key={k.kind} className={`format${k.kind === 'blurb' ? ' default' : ''}`}>
                  <b>{k.label}</b>
                  <span>{k.kind === 'thought' ? '15–30 s' : `up to ${formatDuration(k.maxMs)}`}{k.kind === 'blurb' ? ' · default' : ''}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="section">
          <div className="container promise">
            <div>
              <span className="eyebrow">The algorithm promise</span>
              <div className="big-stat" style={{ marginTop: 16 }}>12 followers<br /><em>→ 100,000</em></div>
              <p className="sub" style={{ marginTop: 20 }}>
                Follower count is not a ranking input. Every new blurb gets a real test audience, and earns the next one by
                how people actually respond: listening through, replaying, replying with their own voice.
              </p>
            </div>
            <div className="tiers">
              {TIERS.map((t, i) => (
                <div className="tier" key={t.name}>
                  <b style={{ textTransform: 'capitalize' }}>{t.name}</b>
                  <div className="bar"><span style={{ width: `${25 + i * 25}%` }} /></div>
                  <small>{Number.isFinite(t.promoteAt) ? `${t.minListens.toLocaleString()}–${t.promoteAt.toLocaleString()} listens` : `${t.minListens.toLocaleString()}+ listens`}</small>
                </div>
              ))}
              <p className="faint" style={{ margin: '6px 4px 0', fontSize: 13.5 }}>
                Each tier is a bigger audience test. Voice replies and follows count most — they mean someone heard you and had something to say.
              </p>
            </div>
          </div>
        </section>

        <div className="container">
          <div className="cta-band">
            <span className="eyebrow">Your turn</span>
            <h2>What would you say if everyone could hear it?</h2>
            <p className="sub" style={{ margin: '0 auto' }}>Start with listening. When you have a thought, you’ll know what to do.</p>
            <div className="ctas">
              <Link href="/listen" className="btn btn-primary">Open the feed <ArrowRightIcon size={18} /></Link>
              <Link href="/link" className="btn btn-glass">Pair a device</Link>
            </div>
            <p className="faint" style={{ margin: '18px auto 0', fontSize: 13.5 }}>
              Real voices, real rules: read our <Link href="/guidelines" style={{ textDecoration: 'underline' }}>Community Guidelines</Link>, how we keep people <Link href="/safety" style={{ textDecoration: 'underline' }}>safe</Link>, and our <Link href="/privacy" style={{ textDecoration: 'underline' }}>Privacy Policy</Link>.
            </p>
          </div>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

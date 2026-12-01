import { BRAND } from '@poddn/core';
import type { Metadata } from 'next';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';

export const metadata: Metadata = { title: 'Privacy' };

export default function Privacy() {
  return (
    <>
      <SiteHeader />
      <main className="prose">
        <h1>Privacy</h1>
        <p className="faint">Placeholder — replace with your reviewed policy before launch.</p>
        <h2>What we collect</h2>
        <p>Your account email, the blurbs you record (audio, transcript, topic), and how you listen (which blurbs, how long, likes, saves, follows). Listening signals power the feed.</p>
        <h2>Anonymous posts</h2>
        <p>Anonymous blurbs never show your name publicly. {BRAND.name} still stores who posted them so we can act on reports and enforce blocks.</p>
        <h2>Devices</h2>
        <p>When you pair glasses, a speaker or a headset, we store a hashed device token and, for Alexa, the Alexa account identifier, so the device can act for you. You can revoke any device in Settings → Devices.</p>
        <h2>Processing</h2>
        <p>Audio is normalized and transcribed by our processing service and third-party speech-to-text providers. We don’t sell your data.</p>
      </main>
      <SiteFooter />
    </>
  );
}

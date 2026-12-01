import { BRAND } from '@poddn/core';
import type { Metadata } from 'next';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';

export const metadata: Metadata = { title: 'Terms' };

export default function Terms() {
  return (
    <>
      <SiteHeader />
      <main className="prose">
        <h1>Terms</h1>
        <p className="faint">Placeholder — replace with reviewed terms before launch.</p>
        <h2>Your voice, your content</h2>
        <p>You own what you post. By posting you give {BRAND.name} permission to host, transcribe, distribute and display it in the service.</p>
        <h2>Be decent</h2>
        <p>No harassment, hate, threats, sexual content involving minors, or impersonation. We moderate automatically and act on reports.</p>
        <h2>Anonymous mode</h2>
        <p>Anonymous is not a shield for abuse. Abuse in anonymous posts is enforced against the account that posted it.</p>
      </main>
      <SiteFooter />
    </>
  );
}

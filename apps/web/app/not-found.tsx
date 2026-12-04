import { brandHue } from '@poddn/core';
import Link from 'next/link';
import { Logo } from '@/components/Icons';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora } from '@/components/Visuals';

export default function NotFound() {
  return (
    <>
      <SiteHeader />
      <main className="center-wrap">
        <Aurora hue={brandHue} />
        <div className="glass form-card" style={{ textAlign: 'center', alignItems: 'center' }}>
          <Logo size={52} />
          <h1>This voice went quiet.</h1>
          <p className="muted" style={{ margin: 0 }}>The blurb or profile you’re looking for doesn’t exist, or was removed.</p>
          <Link href="/listen" className="btn btn-primary">Listen to something else</Link>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}

import { BRAND } from '@poddn/core';
import Link from 'next/link';
import { HUB_PATH, MARKETING_PAGES } from '@/lib/marketing';
import { AuthNav } from './auth/AuthNav';
import { Logo } from './Icons';

export function SiteHeader({ hideAuth = false }: { hideAuth?: boolean }) {
  return (
    <header className="site-header">
      <Link href="/" className="brand" aria-label={`${BRAND.name} home`}>
        <Logo />
        {BRAND.name}
      </Link>
      <nav className="nav" aria-label="Main">
        <Link href="/why-poddn" className="hide-sm">Why Poddn</Link>
        <Link href="/#how" className="hide-sm">How it works</Link>
        {!hideAuth && <AuthNav />}
        <Link href="/listen" className="btn btn-primary btn-sm">Start listening</Link>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <span>© {new Date().getFullYear()} {BRAND.name}. {BRAND.tagline}</span>
      <nav aria-label="Why Poddn" className="footer-explore">
        <Link href={HUB_PATH}>Why {BRAND.name}</Link>
        {MARKETING_PAGES.map((p) => <Link key={p.path} href={p.path}>{p.nav}</Link>)}
      </nav>
      <nav aria-label="Footer">
        <Link href="/listen">Listen</Link>
        <Link href="/signup">Sign up</Link>
        <Link href="/login">Log in</Link>
        <Link href="/link">Pair a device</Link>
        <Link href="/guidelines">Guidelines</Link>
        <Link href="/safety">Safety</Link>
        <Link href="/support">Support</Link>
        <Link href="/privacy">Privacy</Link>
        <Link href="/terms">Terms</Link>
        <Link href="/account/delete">Delete account</Link>
      </nav>
    </footer>
  );
}

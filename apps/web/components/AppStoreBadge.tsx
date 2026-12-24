/**
 * Apple's official "Download on the App Store" badge (public/badges/app-store.svg, unaltered
 * artwork), linking to Poddn's App Store page. Apple's rules: keep the artwork as is, at least
 * 40px tall on screen, with clear space around it.
 */
import { APP_STORE_URL } from '@/lib/app-store';

export function AppStoreBadge({ height = 48, className }: { height?: number; className?: string }) {
  return (
    <a href={APP_STORE_URL} className={`appstore-badge${className ? ` ${className}` : ''}`} aria-label="Download Poddn on the App Store">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/badges/app-store.svg" alt="Download on the App Store" width={Math.round(height * 3.375)} height={height} />
    </a>
  );
}

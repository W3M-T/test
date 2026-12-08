import type { Metadata } from 'next';

/** WWTB pages' metadata (the layout adds the host's manifest and icons). Private: no index, no social previews. */
export const wwtbMetadata: Metadata = {
  title: { absolute: 'WWTB' },
  description: null,
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  // Google's sign-in button needs the page's origin; cross-site requests get only the origin, so
  // paths and ?code= invite links never leak.
  referrer: 'strict-origin-when-cross-origin',
  openGraph: null,
  twitter: null,
};

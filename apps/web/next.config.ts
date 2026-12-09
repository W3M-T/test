import path from 'node:path';
import type { NextConfig } from 'next';

/**
 * Marketing pages that were retired when Poddn became a network for parents, and where their old
 * URLs go now (test/marketing.test.ts checks every target exists).
 */
export const RETIRED_PAGES: [source: string, destination: string][] = [
  ['/vs/x', '/vs/facebook-groups'],
  // The micro-podcasting roundup covers all three of these (Clubhouse included).
  ['/vs/clubhouse', '/best/micro-podcasting-apps'],
  ['/micro-podcasting', '/best/micro-podcasting-apps'],
  ['/why-micro-podcasting-now', '/best/micro-podcasting-apps'],
  ['/for/founders', '/why-poddn'],
  ['/for/experts', '/not-an-influencer'],
  ['/for/sports-fans', '/for/dads'],
];

const nextConfig: NextConfig = {
  // packages/core ships TypeScript source; Turbopack transpiles workspace packages,
  // listing it keeps webpack builds (and older tooling) working too.
  transpilePackages: ['@poddn/core'],
  // Monorepo: trace files from the repo root so Vercel bundles packages/core.
  outputFileTracingRoot: path.join(__dirname, '../..'),
  turbopack: { root: path.join(__dirname, '../..') },
  poweredByHeader: false,
  async rewrites() {
    return [{ source: '/@:handle', destination: '/u/:handle' }];
  },
  async redirects() {
    return RETIRED_PAGES.map(([source, destination]) => ({ source, destination, permanent: true }));
  },
  async headers() {
    return [
      {
        source: '/api/v1/:path*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Access-Control-Allow-Methods', value: 'GET,POST,DELETE,OPTIONS' },
          { key: 'Access-Control-Allow-Headers', value: 'Authorization, Content-Type, X-Listener-Key' },
          { key: 'Access-Control-Max-Age', value: '86400' },
        ],
      },
      {
        source: '/demo/:file*',
        headers: [
          { key: 'Access-Control-Allow-Origin', value: '*' },
          { key: 'Cache-Control', value: 'public, max-age=86400' },
        ],
      },
    ];
  },
};

export default nextConfig;

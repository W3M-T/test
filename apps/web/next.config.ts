import path from 'node:path';
import type { NextConfig } from 'next';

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

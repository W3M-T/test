import { BRAND } from '@poddn/core';
import { MARKETING_PAGES, pageAsText } from '@/lib/marketing';
import { absoluteUrl, SITE_DESCRIPTION } from '@/lib/seo';

export const dynamic = 'force-static';

/** Full text of every marketing page, for AI assistants that prefer one document. */
export function GET() {
  const body = [
    `# ${BRAND.name}: full text`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    ...MARKETING_PAGES.flatMap((p) => [`Source: ${absoluteUrl(p.path)} (updated ${p.updated})`, '', pageAsText(p), '---', '']),
  ].join('\n')
    // Links inside the copy are site paths; a reader of this file needs whole URLs.
    .replace(/\]\(\//g, `](${absoluteUrl()}/`);
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}

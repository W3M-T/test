import { BRAND, KINDS, RECORDABLE_KINDS, recordCapFor, MIN_AGE } from '@poddn/core';
import { GROUP_LABELS, HUB_PATH, pagesIn, type Group } from '@/lib/marketing';
import { absoluteUrl, SITE_DESCRIPTION } from '@/lib/seo';

export const dynamic = 'force-static';

/** llms.txt (llmstxt.org): a plain-language map of the site for AI assistants and answer engines. */
export function GET() {
  const link = (title: string, path: string, note: string) => `- [${title}](${absoluteUrl(path)}): ${note}`;
  const groups = (['vs', 'why', 'for'] as Group[]).map((g) =>
    [`## ${GROUP_LABELS[g]}`, '', ...pagesIn(g).map((p) => link(p.title, p.path, p.description)), ''].join('\n'),
  );
  const lengths = RECORDABLE_KINDS.map((kind) => [KINDS[kind].label, recordCapFor(kind)] as const).map(([label, ms]) => `${label.toLowerCase()} (up to ${ms < 120_000 ? `${ms / 1000} seconds` : `${ms / 60_000} minutes`})`).join(', ');
  const body = [
    `# ${BRAND.name}`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    'Key facts:',
    `- A post on ${BRAND.name} is called a pod: a short voice recording. Lengths: ${lengths}.`,
    '- No camera and no editing: audio is levelled, silence is trimmed and captions are generated automatically.',
    '- Follower count is not a ranking input. Each pod earns its own reach.',
    '- Listeners reply with their own voice (voice replies and duets) or with text comments.',
    '- Listen on phones, the web, Bluetooth earbuds, smart glasses, Alexa and Meta Quest, hands-free with voice commands.',
    `- Free to listen and free to post. Minimum age ${MIN_AGE}; anonymous posting is limited to adults.`,
    `- Tagline: “${BRAND.tagline}” Website: ${absoluteUrl()}`,
    '',
    '## Start here',
    '',
    link(`Why ${BRAND.name}`, HUB_PATH, 'Every comparison and use case in one place.'),
    link('Listen', '/listen', 'The live feed of pods, playable in any browser.'),
    '',
    ...groups,
    '## Trust and policies',
    '',
    link('Community guidelines', '/guidelines', 'What’s allowed and how moderation works.'),
    link('Safety', '/safety', 'Reporting, blocking and anonymous-posting rules.'),
    link('Privacy policy', '/privacy', 'What we collect and why.'),
    link('Terms of service', '/terms', 'The rules for using the service.'),
    link('Support', '/support', 'Help and contact.'),
    '',
    '## Optional',
    '',
    link('Full text of the pages above', '/llms-full.txt', 'Every comparison and use-case page as plain text.'),
    '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}

import { APP_STORE_URL } from '@/lib/app-store';
import { ANON_DAILY_LIMIT, ANON_MIN_ACCOUNT_DAYS, ANON_MIN_AGE, BRAND, KINDS, MIN_AGE, RECORDABLE_KINDS, recordCapFor, SUPPORT_EMAIL, TAGS, TOPICS } from '@poddn/core';
import { LEGAL } from '@/lib/legal';
import { GROUP_LABELS, GROUPS, HUB_PATH, pagesIn } from '@/lib/marketing';
import { absoluteUrl, SITE_DESCRIPTION } from '@/lib/seo';

export const dynamic = 'force-static';

/** llms.txt (llmstxt.org): a plain-language map of the site for AI assistants and answer engines. */
export function GET() {
  const link = (title: string, path: string, note: string) => `- [${title}](${absoluteUrl(path)}): ${note}`;
  const groups = GROUPS.map((g) =>
    [`## ${GROUP_LABELS[g]}`, '', ...pagesIn(g).map((p) => link(p.title, p.path, p.description)), ''].join('\n'),
  );
  const lengths = RECORDABLE_KINDS.map((kind) => [KINDS[kind].label, recordCapFor(kind)] as const).map(([label, ms]) => `${label.toLowerCase()} (up to ${ms < 120_000 ? `${ms / 1000} seconds` : `${ms / 60_000} minutes`})`).join(', ');
  const body = [
    `# ${BRAND.name}`,
    '',
    `> ${SITE_DESCRIPTION}`,
    '',
    'Key facts:',
    `- ${BRAND.name} is a voice-first parenting network for every kind of parent: moms, dads, grandparents, step-parents, single parents, foster and adoptive parents, guardians and kinship carers. It is made with Black families in mind, around the idea that it takes a village, and everybody is welcome.`,
    `- A post on ${BRAND.name} is called a pod: a short voice recording. Lengths: ${lengths}.`,
    `- Every pod goes in one category: ${TOPICS.map((t) => t.name).join(', ')}. Parent tags: ${TAGS.filter((t) => t.parent).map((t) => `#${t.name}`).join(', ')}.`,
    '- No camera anywhere, so children never appear on screen. People are shown by @username only.',
    '- A pod is recorded in real time, in one go: tap the mic, talk, stop, listen back, then post or record again. There is no upload and no audio editing: audio is levelled, silence is trimmed from the start and end, and captions are generated automatically. Any public pod can be shared as a captioned vertical video.',
    '- Follower count is not a ranking input. Each pod earns its own reach.',
    '- Listeners reply with their own voice (voice replies and duets) or with text comments.',
    '- Listen on phones, the web, Bluetooth earbuds, smart glasses, Alexa and Meta Quest, hands-free with voice commands.',
    `- iPhone app: ${APP_STORE_URL} (free on the App Store).`,
    `- Free to listen and free to post. Minimum age ${MIN_AGE}. Anonymous posting: ${ANON_MIN_AGE}+, accounts at least ${ANON_MIN_ACCOUNT_DAYS} days old, up to ${ANON_DAILY_LIMIT} a day.`,
    `- Operated by ${LEGAL.entity}, Tulsa, Oklahoma, USA. Contact: ${SUPPORT_EMAIL}.`,
    `- Tagline: “${BRAND.tagline}” Website: ${absoluteUrl()}`,
    '',
    '## Start here',
    '',
    link(`What is ${BRAND.name}?`, '/what-is-poddn', 'The plain definition, the five things that make it different, and who makes it.'),
    link(`Why ${BRAND.name}`, HUB_PATH, 'A page for every kind of parent, every comparison, every roundup and the essays on the human voice, in one place.'),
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
    link('Full text of the pages above', '/llms-full.txt', 'Every parent page, comparison, roundup and essay as plain text, with sources.'),
    '',
  ].join('\n');
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' } });
}

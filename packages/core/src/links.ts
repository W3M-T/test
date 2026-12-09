/**
 * "Find me elsewhere": the website and social links on a profile.
 *
 * People type a username ("@maya.talks") or paste a profile link; everything is stored as one
 * canonical https URL per place. The database is the authority
 * (supabase/migrations/20261215000001_profile_links.sql holds the same patterns, and
 * apps/web/test/profile-links.test.tsx keeps the two in step); this mirror gives instant feedback
 * while typing and is applied again before anything is drawn, so a profile never renders a link
 * that isn't a plain https one.
 */

/** Longest stored link, in characters. */
export const LINK_MAX = 200;
/** How many socials one profile can list (the website is on top of these). */
export const SOCIALS_MAX = 6;

export const SOCIAL_KEYS = [
  'instagram', 'tiktok', 'youtube', 'facebook', 'x', 'threads', 'linkedin', 'pinterest', 'substack', 'podcast',
] as const;
export type SocialKey = (typeof SOCIAL_KEYS)[number];
export type LinkKey = 'website' | SocialKey;
/** profiles.socials: place → canonical https URL. */
export type ProfileSocials = Partial<Record<SocialKey, string>>;

/**
 * The standard URL parser, which every runtime here has (browsers, Node, Expo). Declared locally
 * because this package is built without DOM or Node typings.
 */
interface Url {
  protocol: string; username: string; password: string; port: string; hostname: string;
  pathname: string; search: string; hash: string; readonly origin: string; readonly href: string;
  readonly searchParams: { get(name: string): string | null };
}
declare const URL: new (url: string) => Url;

const HOST = '([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.])+[a-z][a-z0-9-]{0,61}[a-z0-9]';
/** Any public https address: a real hostname (no IPs, ports or logins), printable ASCII after it. */
export const WEB_URL_PATTERN = `^https://${HOST}([/?#][!#-;=?-~]*)?$`;
/** Link shorteners hide where a link goes, so they aren't accepted. */
export const SHORTENER_PATTERN =
  '^https://(www[.])?(bit[.]ly|t[.]co|tinyurl[.]com|goo[.]gl|ow[.]ly|is[.]gd|buff[.]ly|cutt[.]ly|rebrand[.]ly|shorturl[.]at|tiny[.]cc|rb[.]gy|t[.]ly|lnkd[.]in)([/?#]|$)';

/**
 * What a stored link must look like, per place. Written without backslashes so the very same
 * text works as a JavaScript and a Postgres regular expression.
 */
export const LINK_PATTERNS: Record<LinkKey, string> = {
  website: WEB_URL_PATTERN,
  instagram: '^https://www[.]instagram[.]com/[A-Za-z0-9._]{1,30}$',
  tiktok: '^https://www[.]tiktok[.]com/@[A-Za-z0-9._]{2,24}$',
  youtube: '^https://www[.]youtube[.]com/(@[A-Za-z0-9._-]{3,30}|channel/UC[A-Za-z0-9_-]{22}|(c|user)/[A-Za-z0-9._-]{1,100})$',
  facebook: '^https://www[.]facebook[.]com/([A-Za-z0-9.-]{1,50}|profile[.]php[?]id=[0-9]{1,20}|groups/[A-Za-z0-9.-]{1,100}|people/[A-Za-z0-9%.-]{1,100}/[0-9]{1,20})$',
  x: '^https://x[.]com/[A-Za-z0-9_]{1,15}$',
  threads: '^https://www[.]threads[.]com/@[A-Za-z0-9._]{1,30}$',
  linkedin: '^https://www[.]linkedin[.]com/(in|company)/[A-Za-z0-9_%-]{1,100}$',
  pinterest: '^https://www[.]pinterest[.]com/[A-Za-z0-9_]{1,30}$',
  substack: '^https://([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?[.]substack[.]com|substack[.]com/@[A-Za-z0-9_-]{1,50})$',
  podcast: WEB_URL_PATTERN,
};

const COMPILED = Object.fromEntries(
  (Object.keys(LINK_PATTERNS) as LinkKey[]).map((k) => [k, new RegExp(LINK_PATTERNS[k])]),
) as Record<LinkKey, RegExp>;
const SHORTENER = new RegExp(SHORTENER_PATTERN);

/** Is this exactly what we'd store for that place? The same test the database runs. */
export function isCanonicalLink(key: LinkKey, url: unknown): url is string {
  if (typeof url !== 'string' || url.length > LINK_MAX || !COMPILED[key]?.test(url)) return false;
  return key === 'website' || key === 'podcast' ? !SHORTENER.test(url) : true;
}

export type LinkResult = { ok: true; url: string } | { ok: false; message: string };
const bad = (message: string): LinkResult => ({ ok: false, message });

const NOT_HTTP = 'Links have to start with https://';
const TOO_LONG = `Keep links under ${LINK_MAX} characters.`;

/** Typed text → URL object, or why not. Adds https:// when there's no scheme; refuses every other scheme. */
function parseHttp(raw: string): Url | string {
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) return 'Links can’t have spaces in them.';
  if (raw.length > LINK_MAX * 2) return TOO_LONG;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(raw);
  // "example.com:8080" reads as a scheme too; it's refused below for the port instead.
  if (scheme && !/^https?$/i.test(scheme[1]!) && !/^[a-z0-9.-]+:[0-9]+(\/|$)/i.test(raw)) return NOT_HTTP;
  if (/^https?:/i.test(raw) && !/^https?:\/\//i.test(raw)) return NOT_HTTP;
  let url: Url;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return 'That doesn’t look like a link.';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return NOT_HTTP;
  if (url.username || url.password || url.port) return 'Use a plain web address, without a login or port.';
  if (!new RegExp(`^${HOST}$`).test(url.hostname)) return 'That doesn’t look like a web address.';
  return url;
}

/** Any site: "mayatalks.com" → "https://mayatalks.com". Always https; no shorteners. */
function normalizeWebUrl(input: string): LinkResult {
  const url = parseHttp(input.trim());
  if (typeof url === 'string') return bad(url);
  url.protocol = 'https:';
  const bare = url.pathname === '/' && !url.search && !url.hash;
  const out = bare ? url.origin : url.href;
  if (out.length > LINK_MAX) return bad(TOO_LONG);
  if (SHORTENER.test(out)) return bad('Use the full link, not a shortened one.');
  if (!COMPILED.website.test(out)) return bad('That doesn’t look like a web address.');
  return { ok: true, url: out };
}

export function normalizeWebsite(input: string): LinkResult {
  return normalizeWebUrl(input);
}

interface Rule {
  /** Hostnames (after www./m./mobile. is dropped) that belong to this place. */
  host: RegExp;
  /** A bare username → canonical URL (null: not a username we recognise). */
  fromHandle: (handle: string) => string | null;
  /** A pasted link on the right host → canonical URL (null: not a profile link). */
  fromUrl: (segments: string[], url: Url, host: string) => string | null;
  /** First path segments that are part of the site, not somebody's profile. */
  reserved?: string[];
}

const seg1 = (base: string, re: RegExp, at = false) => (handle: string) =>
  re.test(handle) ? `${base}${at ? '@' : ''}${handle}` : null;

const RULES: Record<Exclude<SocialKey, 'podcast'>, Rule> = {
  instagram: {
    host: /^instagram\.com$/,
    fromHandle: seg1('https://www.instagram.com/', /^[A-Za-z0-9._]{1,30}$/),
    fromUrl: (s) => (s.length === 1 ? RULES.instagram.fromHandle(s[0]!) : null),
    reserved: ['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'direct', 'tv', 'about'],
  },
  tiktok: {
    host: /^tiktok\.com$/,
    fromHandle: seg1('https://www.tiktok.com/', /^[A-Za-z0-9._]{2,24}$/, true),
    fromUrl: (s) => (s[0]?.startsWith('@') ? RULES.tiktok.fromHandle(s[0].slice(1)) : null),
  },
  youtube: {
    host: /^youtube\.com$/,
    fromHandle: seg1('https://www.youtube.com/', /^[A-Za-z0-9._-]{3,30}$/, true),
    fromUrl: (s) => {
      if (s[0]?.startsWith('@')) return RULES.youtube.fromHandle(s[0].slice(1));
      if ((s[0] === 'channel' || s[0] === 'c' || s[0] === 'user') && s[1]) return `https://www.youtube.com/${s[0]}/${s[1]}`;
      return null;
    },
  },
  facebook: {
    host: /^(facebook|fb)\.com$/,
    fromHandle: seg1('https://www.facebook.com/', /^[A-Za-z0-9.-]{1,50}$/),
    fromUrl: (s, url) => {
      const id = url.searchParams.get('id');
      if (s[0] === 'profile.php') return id && /^[0-9]+$/.test(id) ? `https://www.facebook.com/profile.php?id=${id}` : null;
      if (s[0] === 'groups') return s[1] ? `https://www.facebook.com/groups/${s[1]}` : null;
      if (s[0] === 'people') return s[1] && s[2] ? `https://www.facebook.com/people/${s[1]}/${s[2]}` : null;
      return s.length === 1 ? RULES.facebook.fromHandle(s[0]!) : null;
    },
    reserved: ['watch', 'marketplace', 'login', 'login.php', 'sharer', 'sharer.php', 'share', 'pages', 'events', 'gaming', 'home.php', 'photo', 'photo.php', 'reel', 'stories', 'story.php'],
  },
  x: {
    host: /^(x|twitter)\.com$/,
    fromHandle: seg1('https://x.com/', /^[A-Za-z0-9_]{1,15}$/),
    fromUrl: (s) => (s[0] ? RULES.x.fromHandle(s[0]) : null),
    reserved: ['home', 'explore', 'search', 'i', 'intent', 'share', 'hashtag', 'settings', 'messages', 'notifications', 'login', 'signup'],
  },
  threads: {
    host: /^threads\.(com|net)$/,
    fromHandle: seg1('https://www.threads.com/', /^[A-Za-z0-9._]{1,30}$/, true),
    fromUrl: (s) => (s[0]?.startsWith('@') ? RULES.threads.fromHandle(s[0].slice(1)) : null),
  },
  linkedin: {
    host: /^([a-z]{2}\.)?linkedin\.com$/,
    fromHandle: seg1('https://www.linkedin.com/in/', /^[A-Za-z0-9_%-]{1,100}$/),
    fromUrl: (s) => ((s[0] === 'in' || s[0] === 'company') && s[1] ? `https://www.linkedin.com/${s[0]}/${s[1]}` : null),
  },
  pinterest: {
    host: /^([a-z]{2}\.)?pinterest\.(com|ca|co\.uk|com\.au|de|fr|es|it|com\.mx|pt|se|nz|ie|at|ch|jp|co\.kr|ph|cl)$/,
    fromHandle: seg1('https://www.pinterest.com/', /^[A-Za-z0-9_]{1,30}$/),
    fromUrl: (s) => (s[0] ? RULES.pinterest.fromHandle(s[0]) : null),
    reserved: ['pin', 'search', 'ideas', 'today', 'login', 'business'],
  },
  substack: {
    host: /^([a-z0-9-]+\.)?substack\.com$/,
    fromHandle: (h) => (/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/i.test(h) ? `https://${h.toLowerCase()}.substack.com` : null),
    fromUrl: (s, _url, host) => {
      if (host === 'substack.com') return s[0]?.startsWith('@') ? `https://substack.com/${s[0]}` : null;
      const name = host.slice(0, -'.substack.com'.length);
      if (name === 'open') return s[0] === 'pub' && s[1] ? RULES.substack.fromHandle(s[1]) : null;
      return RULES.substack.fromHandle(name);
    },
  },
};

interface PlatformInfo {
  key: LinkKey;
  name: string;
  /** Shown inside the empty field. */
  placeholder: string;
  /** What the field accepts, in a few words. */
  accepts: 'link' | 'username or link';
  /** 24×24 line icon, as path data (stroke only): the app and the site draw it the same way. */
  glyph: string[];
}

const ROUND_SQUARE = 'M7.5 3.5h9a4 4 0 0 1 4 4v9a4 4 0 0 1-4 4h-9a4 4 0 0 1-4-4v-9a4 4 0 0 1 4-4Z';
const CIRCLE = 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18Z';

/** The website first, then socials in the order they're offered and shown. */
export const LINK_PLATFORMS: PlatformInfo[] = [
  { key: 'website', name: 'Website', placeholder: 'yoursite.com', accepts: 'link',
    glyph: [CIRCLE, 'M3 12h18', 'M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9s1.3-6.4 3.8-9Z'] },
  { key: 'instagram', name: 'Instagram', placeholder: '@username', accepts: 'username or link',
    glyph: [ROUND_SQUARE, 'M12 8.2a3.8 3.8 0 1 0 0 7.6a3.8 3.8 0 0 0 0-7.6Z', 'M16.9 7.1h.01'] },
  { key: 'tiktok', name: 'TikTok', placeholder: '@username', accepts: 'username or link',
    glyph: ['M14 3.5v11.2a3.8 3.8 0 1 1-3.8-3.8', 'M14 3.5c.3 2.6 2 4.4 4.8 4.7'] },
  { key: 'youtube', name: 'YouTube', placeholder: '@channel', accepts: 'username or link',
    glyph: ['M5.5 6h13a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-13a3 3 0 0 1-3-3V9a3 3 0 0 1 3-3Z', 'M10.2 9.3v5.4l4.6-2.7-4.6-2.7Z'] },
  { key: 'facebook', name: 'Facebook', placeholder: 'username or page link', accepts: 'username or link',
    glyph: [CIRCLE, 'M15.6 7.2h-1c-1.3 0-2.1.8-2.1 2.1V21', 'M9.8 12.6h5.2'] },
  { key: 'x', name: 'X', placeholder: '@username', accepts: 'username or link',
    glyph: ['M4.5 4.5l15 15', 'M19.5 4.5l-15 15'] },
  { key: 'threads', name: 'Threads', placeholder: '@username', accepts: 'username or link',
    glyph: ['M15.5 12a3.5 3.5 0 1 0-7 0a3.5 3.5 0 0 0 7 0Zm0 0v1.3a2.4 2.4 0 0 0 4.8 0V12a8.3 8.3 0 1 0-3.6 6.8'] },
  { key: 'linkedin', name: 'LinkedIn', placeholder: 'username or profile link', accepts: 'username or link',
    glyph: ['M5.5 3.5h13a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2Z', 'M8 10.8v5.7', 'M8 7.7h.01', 'M11.6 16.5v-5.7', 'M11.6 13.4a2.3 2.3 0 0 1 4.6 0v3.1'] },
  { key: 'pinterest', name: 'Pinterest', placeholder: 'username', accepts: 'username or link',
    glyph: [CIRCLE, 'M10.3 19.2l1.8-8.2', 'M9.4 13.1c-1.2-2.9.6-5.6 3.1-5.6 2.1 0 3.5 1.5 3.5 3.4 0 2.3-1.4 3.9-3.1 3.9-.9 0-1.6-.4-1.9-1'] },
  { key: 'substack', name: 'Substack', placeholder: 'yourname.substack.com', accepts: 'username or link',
    glyph: ['M5 4.5h14', 'M5 8.5h14', 'M5 12.5h14v8l-7-4-7 4v-8Z'] },
  { key: 'podcast', name: 'Podcast', placeholder: 'Link to your show', accepts: 'link',
    glyph: ['M12 13.5a2 2 0 1 0 0-4a2 2 0 0 0 0 4Zm0 0v7', 'M7.8 15.7a6 6 0 1 1 8.4 0', 'M5 18.5a10 10 0 1 1 14 0'] },
];
/** Just the socials (everything but the website). */
export const SOCIAL_PLATFORMS = LINK_PLATFORMS.filter((p) => p.key !== 'website') as (PlatformInfo & { key: SocialKey })[];
/** The "you're leaving Poddn" arrow drawn at the end of every link. */
export const EXTERNAL_GLYPH = ['M8 16 16 8', 'M9.5 8H16v6.5'];

export const linkPlatform = (key: LinkKey): PlatformInfo => LINK_PLATFORMS.find((p) => p.key === key)!;

/**
 * A username or a pasted profile link → the one canonical URL for that place.
 * "@maya.talks", "instagram.com/maya.talks/" and "https://m.instagram.com/maya.talks?igsh=x" all
 * become "https://www.instagram.com/maya.talks".
 */
export function normalizeSocial(key: SocialKey, input: string): LinkResult {
  const raw = input.trim();
  const name = linkPlatform(key).name;
  if (key === 'podcast') return normalizeWebUrl(raw);
  const rule = RULES[key];
  const notProfile = bad(`Enter your ${name} username or the link to your profile.`);
  if (!raw) return notProfile;

  const head = raw.replace(/^[a-z][a-z0-9+.-]*:\/*/i, '').split(/[/?#]/)[0]!.toLowerCase().replace(/^(www|m|mobile)\./, '');
  const looksLikeLink = /^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.includes('/') || rule.host.test(head);
  let out: string | null;
  if (looksLikeLink) {
    const url = parseHttp(raw);
    if (typeof url === 'string') return bad(url);
    const host = url.hostname.replace(/^(www|m|mobile)\./, '');
    if (!rule.host.test(host)) return bad(`That’s not a link to ${name}.`);
    const segments = url.pathname.split('/').filter(Boolean);
    if (segments[0] && rule.reserved?.includes(segments[0].toLowerCase())) return notProfile;
    out = rule.fromUrl(segments, url, host);
  } else {
    const handle = raw.replace(/^@+/, '');
    out = rule.reserved?.includes(handle.toLowerCase()) ? null : rule.fromHandle(handle);
  }
  if (!out) return notProfile;
  if (out.length > LINK_MAX) return bad(TOO_LONG);
  return isCanonicalLink(key, out) ? { ok: true, url: out } : notProfile;
}

/** What people typed, per place. Empty text means "not listed". */
export type LinkDraft = Partial<Record<LinkKey, string>>;

export interface LinksOutcome {
  /** True when everything typed is fine and within the limits. */
  ok: boolean;
  website: string | null;
  socials: ProfileSocials;
  /** A message for each field that needs fixing. */
  errors: Partial<Record<LinkKey, string>>;
  /** A problem with the whole set (too many), or null. */
  problem: string | null;
}

/** Checks a whole edit form at once. */
export function normalizeLinks(draft: LinkDraft): LinksOutcome {
  const errors: LinksOutcome['errors'] = {};
  const socials: ProfileSocials = {};
  let website: string | null = null;
  for (const { key } of LINK_PLATFORMS) {
    const text = (draft[key] ?? '').trim();
    if (!text) continue;
    const r = key === 'website' ? normalizeWebsite(text) : normalizeSocial(key, text);
    if (!r.ok) errors[key] = r.message;
    else if (key === 'website') website = r.url;
    else socials[key] = r.url;
  }
  const count = Object.keys(socials).length + Object.keys(errors).filter((k) => k !== 'website').length;
  const problem = count > SOCIALS_MAX ? `Pick up to ${SOCIALS_MAX} socials (${count} now).` : null;
  return { ok: !problem && Object.keys(errors).length === 0, website, socials, errors, problem };
}

function decoded(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** The short text for a link: "@maya.talks", "mayatalks.com", "maya.substack.com". */
export function linkHandle(key: LinkKey, url: string): string {
  let u: Url;
  try {
    u = new URL(url);
  } catch {
    return '';
  }
  const host = u.hostname.replace(/^www\./, '');
  if (key === 'website' || key === 'podcast') return host;
  if (key === 'substack') return host === 'substack.com' ? u.pathname.slice(1) : host;
  const segments = u.pathname.split('/').filter(Boolean).map(decoded);
  const last = segments[segments.length - 1] ?? '';
  if (key === 'facebook' && segments[0] === 'profile.php') return 'Profile';
  if (key === 'facebook' && segments[0] === 'people') return (segments[1] ?? '').replace(/-/g, ' ');
  if (key === 'youtube' && segments[0] !== undefined && !segments[0].startsWith('@')) return segments[0] === 'channel' ? 'Channel' : last;
  if (key === 'linkedin' || key === 'facebook') return last;
  return last.startsWith('@') ? last : `@${last}`;
}

export interface ProfileLink {
  key: LinkKey;
  /** "Instagram" */
  name: string;
  url: string;
  /** "@maya.talks" / "mayatalks.com" */
  handle: string;
  /** What the chip says: the site's own address for a website, the place's name for the rest. */
  label: string;
  glyph: string[];
}

/**
 * The links to draw on a profile, website first. Anything that isn't exactly a canonical https
 * link is left out, whatever the server sent.
 */
export function profileLinks(profile: { website?: unknown; socials?: unknown } | null | undefined): ProfileLink[] {
  if (!profile) return [];
  const socials = profile.socials && typeof profile.socials === 'object' ? (profile.socials as Record<string, unknown>) : {};
  const out: ProfileLink[] = [];
  for (const p of LINK_PLATFORMS) {
    const url = p.key === 'website' ? profile.website : socials[p.key];
    if (!isCanonicalLink(p.key, url)) continue;
    const handle = linkHandle(p.key, url);
    out.push({ key: p.key, name: p.name, url, handle, label: p.key === 'website' ? handle : p.name, glyph: p.glyph });
  }
  return out.slice(0, SOCIALS_MAX + 1);
}

/** Stored links → the text to prefill an edit form with (usernames where that's natural). */
export function linkDraft(profile: { website?: unknown; socials?: unknown } | null | undefined): LinkDraft {
  const draft: LinkDraft = {};
  for (const l of profileLinks(profile)) {
    const short = l.handle.startsWith('@') && l.key !== 'substack';
    draft[l.key] = short ? l.handle : l.url.replace(/^https:\/\/(www\.)?/, '');
  }
  return draft;
}

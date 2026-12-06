import { DESCRIPTION_MAX, LINK_MAX, TITLE_MAX } from './config.ts';

export interface TopicInput {
  title: string;
  description: string;
  link: string;
}

export interface TopicValues {
  title: string;
  description: string;
  link: string | null;
}

export type FieldErrors = Partial<Record<keyof TopicInput, string>>;

/** Collapses control characters (keeps newlines in descriptions) and trims. */
function clean(s: string, keepNewlines: boolean): string {
  // eslint-disable-next-line no-control-regex
  const re = keepNewlines ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g;
  return s.replace(re, ' ').trim();
}

/** Accepts only an absolute http or https address with a host and no embedded credentials. */
export function normalizeLink(input: string): { ok: true; url: string | null } | { ok: false; error: string } {
  const raw = input.trim();
  if (!raw) return { ok: true, url: null };
  if (raw.length > LINK_MAX) return { ok: false, error: `Links can be up to ${LINK_MAX.toLocaleString('en-US')} characters.` };
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return { ok: false, error: 'Enter a full link starting with http:// or https://.' };
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') {
    return { ok: false, error: 'Links must start with http:// or https://.' };
  }
  if (!u.hostname || u.username || u.password) {
    return { ok: false, error: 'Enter a full link starting with http:// or https://.' };
  }
  const href = u.toString();
  if (href.length > LINK_MAX) return { ok: false, error: `Links can be up to ${LINK_MAX.toLocaleString('en-US')} characters.` };
  return { ok: true, url: href };
}

export function validateTopic(input: TopicInput): { ok: true; values: TopicValues } | { ok: false; errors: FieldErrors } {
  const errors: FieldErrors = {};
  const title = clean(input.title ?? '', false);
  const description = clean(input.description ?? '', true);
  if (!title) errors.title = 'Add a title.';
  else if (title.length > TITLE_MAX) errors.title = `Titles can be up to ${TITLE_MAX} characters.`;
  if (!description) errors.description = 'Add a short description.';
  else if (description.length > DESCRIPTION_MAX) errors.description = `Descriptions can be up to ${DESCRIPTION_MAX} characters.`;
  const link = normalizeLink(input.link ?? '');
  if (!link.ok) errors.link = link.error;
  if (Object.keys(errors).length || !link.ok) return { ok: false, errors };
  return { ok: true, values: { title, description, link: link.url } };
}

/** "example.com" for display. */
export function siteName(link: string): string {
  try {
    return new URL(link).hostname.replace(/^www\./, '');
  } catch {
    return link;
  }
}

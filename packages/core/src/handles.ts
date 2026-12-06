/**
 * Username rules. The database is the authority (supabase/migrations/*_usernames.sql);
 * this mirror gives instant feedback while typing.
 */
export const HANDLE_MIN = 3;
export const HANDLE_MAX = 24;
export const HANDLE_RULES = '3–24 letters, numbers, underscores or periods.';
/** After onboarding, a username can be changed this often. */
export const HANDLE_CHANGE_COOLDOWN_DAYS = 7;

/**
 * How Poddn names people: by username only ("@maya.talks"), never a real name. Anonymous pods (and
 * anything without a username) say "Anonymous". The database keeps display_name equal to the handle.
 */
export function nameOf(author: { handle?: string | null } | null | undefined, anonymous = false): string {
  return anonymous || !author?.handle || author.handle === 'anonymous' ? 'Anonymous' : `@${author.handle}`;
}

/** A username read aloud: "maya.talks" → "maya talks". */
export function spokenName(handle: string): string {
  return handle.replace(/[._]+/g, ' ').trim();
}

const RESERVED = new Set([
  'admin', 'administrator', 'root', 'system', 'support', 'help', 'official', 'staff', 'team', 'moderator', 'mod',
  'security', 'safety', 'legal', 'privacy', 'terms', 'api', 'www', 'app', 'login', 'signup', 'settings', 'account',
  'profile', 'me', 'you', 'home', 'feed', 'listen', 'link', 'discover', 'search', 'trending', 'inbox', 'record',
  'anonymous', 'null', 'undefined', 'everyone',
]);

/** Lowercase, strip a leading @ and anything that can't be in a handle. */
export function normalizeHandle(input: string): string {
  return input.trim().replace(/^@+/, '').toLowerCase().replace(/[^a-z0-9_.]/g, '').slice(0, HANDLE_MAX);
}

/** A problem with the handle's shape, or null. Availability is checked server-side. */
export function handleFormatProblem(handle: string): string | null {
  const h = handle.toLowerCase();
  if (!new RegExp(`^[a-z0-9_.]{${HANDLE_MIN},${HANDLE_MAX}}$`).test(h)) return `Use ${HANDLE_RULES}`;
  if (!/[a-z]/.test(h)) return 'Include at least one letter.';
  if (/^[._]|[._]$/.test(h)) return 'Can’t start or end with a period or underscore.';
  if (h.includes('..')) return 'No double periods.';
  if (RESERVED.has(h) || /^(poddn|podden)/.test(h)) return 'That username is reserved.';
  return null;
}

export interface HandleCheck {
  handle: string;
  available: boolean;
  reason: string | null;
  suggestions: string[];
}

/**
 * One sign-in for poddn.com and wwtb.poddn.com: on the production hosts the Supabase session
 * cookies are set on ".poddn.com", so signing in on either site signs you in on both (and signing
 * out does the same). Local development and preview deployments keep host-only cookies.
 *
 * Every poddn.com subdomain receives these cookies. Today those are www, wwtb and the bare domain
 * (all this Vercel project) and send (Resend's bounce domain, which browsers never visit; email
 * click tracking is off). Don't point a new poddn.com subdomain at someone else's service without
 * revisiting this.
 */
export const SESSION_ROOT = 'poddn.com';

/** ".poddn.com" on poddn.com and its subdomains; undefined elsewhere (host-only cookies). */
export function sessionCookieDomain(host: string | null | undefined): string | undefined {
  const h = (host ?? '').toLowerCase().replace(/:\d+$/, '');
  return h === SESSION_ROOT || h.endsWith(`.${SESSION_ROOT}`) ? `.${SESSION_ROOT}` : undefined;
}

const SESSION_COOKIE = /^sb-[a-z0-9]+-auth-token(\.\d+)?$/;
const MOVED_FLAG = 'poddn.session-domain';
/** The same lifetime @supabase/ssr gives its cookies (400 days). */
const MAX_AGE = 400 * 24 * 60 * 60;

/**
 * Once per browser and site: a session saved before sessions were shared (a cookie for this host
 * only) moves to the shared domain, so nobody is signed out by the change and there is never a
 * host-only and a shared copy side by side.
 */
export function moveSessionToSharedDomain(doc: { cookie: string }, storage: Pick<Storage, 'getItem' | 'setItem'>, domain: string, secure: boolean) {
  try {
    if (storage.getItem(MOVED_FLAG) === domain) return;
    const seen = new Map<string, string>();
    for (const part of doc.cookie.split(';')) {
      const i = part.indexOf('=');
      if (i < 0) continue;
      const name = part.slice(0, i).trim();
      if (SESSION_COOKIE.test(name) && !seen.has(name)) seen.set(name, part.slice(i + 1).trim());
    }
    for (const [name, value] of seen) {
      // No Domain attribute: this removes only the host-only copy.
      doc.cookie = `${name}=; Max-Age=0; Path=/`;
      doc.cookie = `${name}=${value}; Domain=${domain}; Path=/; Max-Age=${MAX_AGE}; SameSite=Lax${secure ? '; Secure' : ''}`;
    }
    storage.setItem(MOVED_FLAG, domain);
  } catch {
    // Cookies or storage blocked: the session stays where it is.
  }
}

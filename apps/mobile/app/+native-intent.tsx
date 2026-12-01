/**
 * Map incoming universal links / deep links from the web share pages onto app routes:
 *   https://poddn.app/b/<id>     → /blurb/<id>
 *   https://poddn.app/@<handle>  → /u/<handle>
 *   poddn://blurb/<id>           → unchanged
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    const url = new URL(path, 'poddn://app');
    const p = url.pathname;
    const blurb = p.match(/^\/b\/([^/]+)/);
    if (blurb) return `/blurb/${blurb[1]}?autoplay=1`;
    const at = p.match(/^\/@([^/]+)/);
    if (at) return `/u/${at[1]}`;
    if (p.startsWith('/listen')) return '/';
    if (p.startsWith('/link')) return '/settings/devices';
    return path;
  } catch {
    return path;
  }
}

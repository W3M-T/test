import type { Tab } from '@/components/wwtb/Shell';

/** Which section a WWTB path belongs to ("/wwtb" prefix locally, none on wwtb.poddn.com). */
export function tabOf(path: string, base: string): Tab {
  const p = (base && path.startsWith(base) ? path.slice(base.length) : path) || '/';
  const first = p.split('/')[1] ?? '';
  if (first === '' || first === 'chat') return 'chat';
  if (first === 'board' || first === 'new' || first === 'edit') return 'board';
  if ( first === 'rundown' || first === 'past' || first === 'admin' || first === 'settings') return first;
  return null;
}

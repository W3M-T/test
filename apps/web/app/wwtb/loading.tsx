'use client';
import { usePathname } from 'next/navigation';
import { Loading } from '@/components/wwtb/Board';
import { useWwtb } from '@/components/wwtb/context';
import { Shell } from '@/components/wwtb/Shell';
import { tabOf } from '@/lib/wwtb/tabs';

/** While a WWTB page is on its way: the header and tabs stay put, the section shows "Loading…". */
export default function WwtbLoading() {
  const { me, base, signOut } = useWwtb();
  const path = usePathname() ?? '/';
  return (
    <Shell base={base} name={me.name} hue={me.hue} email={me.email} isAdmin={me.isAdmin} active={tabOf(path, base)} onSignOut={signOut}>
      <Loading error={null} />
    </Shell>
  );
}

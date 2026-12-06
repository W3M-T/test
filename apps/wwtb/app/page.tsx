import { redirect } from 'next/navigation';
import { SignInScreen } from '@/components/shell';
import { currentMember } from '@/lib/server';

export default async function Home() {
  if (await currentMember()) redirect('/board');
  return <SignInScreen />;
}

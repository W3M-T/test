import Link from 'next/link';
import { Shell, SignInScreen } from '@/components/shell';
import { currentMember } from '@/lib/server';

export default async function NotFound() {
  const member = await currentMember();
  if (!member) return <SignInScreen />;
  return (
    <Shell member={member} active={null}>
      <div className="narrow" style={{ padding: '40px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
        <h1 className="h1">Nothing here</h1>
        <p className="ds">That page does not exist.</p>
        <Link href="/board" className="btn bp" style={{ alignSelf: 'flex-start' }}>
          Back to the board
        </Link>
      </div>
    </Shell>
  );
}

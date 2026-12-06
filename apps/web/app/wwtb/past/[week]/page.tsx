import { PastWeekScreen } from '@/components/wwtb/Rundown';

export default async function WwtbPastWeekPage({ params }: { params: Promise<{ week: string }> }) {
  const { week } = await params;
  return <PastWeekScreen showDate={week} />;
}

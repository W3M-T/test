import { MarketingView } from '@/components/marketing/MarketingView';
import { marketingPageOrThrow } from '@/lib/marketing';
import { marketingMetadata } from '@/lib/seo';

const page = marketingPageOrThrow('/public-voice-notes');

export const metadata = marketingMetadata(page);

export default function Page() {
  return <MarketingView page={page} />;
}

import { MarketingView } from '@/components/marketing/MarketingView';
import { marketingPageOrThrow } from '@/lib/marketing';
import { marketingMetadata } from '@/lib/seo';

const page = marketingPageOrThrow('/why-micro-podcasting-now');

export const metadata = marketingMetadata(page);

export default function Page() {
  return <MarketingView page={page} />;
}

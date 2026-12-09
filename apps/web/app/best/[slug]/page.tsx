import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { MarketingView } from '@/components/marketing/MarketingView';
import { marketingPage, slugsIn } from '@/lib/marketing';
import { marketingMetadata } from '@/lib/seo';

type Params = Promise<{ slug: string }>;

export const dynamicParams = false;

export function generateStaticParams() {
  return slugsIn('best');
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const page = marketingPage(`/best/${(await params).slug}`);
  return page ? marketingMetadata(page) : {};
}

export default async function Page({ params }: { params: Params }) {
  const page = marketingPage(`/best/${(await params).slug}`);
  if (!page) notFound();
  return <MarketingView page={page} />;
}

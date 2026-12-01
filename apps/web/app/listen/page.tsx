import { isTopicSlug, type BlurbCard, type FeedMode } from '@poddn/core';
import type { Metadata } from 'next';
import Listener from '@/components/Listener';
import { getReadStore } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Listen',
  description: 'A feed of people talking. Swipe, use your keyboard, a Quest controller, or your voice.',
};

type Search = Promise<{ b?: string; mode?: string; topic?: string }>;

export default async function ListenPage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const topic = sp.topic && isTopicSlug(sp.topic) ? sp.topic : null;
  const mode: FeedMode = topic ? 'topic' : sp.mode === 'trending' || sp.mode === 'following' ? sp.mode : 'for_you';
  const store = getReadStore();
  let items: BlurbCard[] = [];
  try {
    items = await store.feed({ mode, topic, limit: 10 });
    if (sp.b) {
      const first = await store.blurb(sp.b);
      if (first) items = [first, ...items.filter((x) => x.id !== first.id)];
    }
  } catch (e) {
    console.error('[listen] feed failed', e);
  }
  return <Listener initial={items} initialMode={mode} initialTopic={topic} />;
}

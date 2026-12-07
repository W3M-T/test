import { isTagSlug, isTopicSlug, type BlurbCard, type FeedMode } from '@poddn/core';
import type { Metadata } from 'next';
import Listener from '@/components/Listener';
import { parseTab } from '@/lib/conversation';
import { getReadStore } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Listen',
  description: 'A feed of people talking. Hear pods from real people, hands-free on any device: swipe, use your keyboard, a Quest controller, or your voice.',
  alternates: { canonical: '/listen' },
};

type Search = Promise<{ b?: string; mode?: string; topic?: string; tag?: string; c?: string }>;

export default async function ListenPage({ searchParams }: { searchParams: Search }) {
  const sp = await searchParams;
  const topic = sp.topic && isTopicSlug(sp.topic) ? sp.topic : null;
  const tag = sp.tag && isTagSlug(sp.tag) ? sp.tag : null;
  const mode: FeedMode = topic ? 'topic' : sp.mode === 'trending' || sp.mode === 'following' ? sp.mode : 'for_you';
  const store = getReadStore();
  let items: BlurbCard[] = [];
  let pinnedId: string | null = null;
  try {
    items = await store.feed({ mode, topic, tag, limit: 10 });
    if (sp.b) {
      const first = await store.blurb(sp.b);
      if (first) {
        items = [first, ...items.filter((x) => x.id !== first.id)];
        pinnedId = first.id;
      }
    }
  } catch (e) {
    console.error('[listen] feed failed', e);
  }
  return (
    <>
      <h1 className="sr-only">Listen to Poddn: a feed of people talking</h1>
      <Listener initial={items} initialMode={mode} initialTopic={topic} initialTag={tag} pinnedId={pinnedId}
        initialConversation={pinnedId ? parseTab(sp.c) : null} />
    </>
  );
}

import { isTagSlug, isTopicSlug, type BlurbCard, type FeedMode } from '@poddn/core';
import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import Listener from '@/components/Listener';
import { parseTab } from '@/lib/conversation';
import { parseResume, resumeFor, RESUME_COOKIE } from '@/lib/resume';
import { getReadStore } from '@/lib/store';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = {
  title: 'Listen: Parents Talking, One Short Pod at a Time',
  description: 'A feed of parents talking: vents, tips, wins, questions and the funny stuff, in short voice pods. Swipe, use your keyboard, a Quest controller or your voice.',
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
  let resumeMs: number | null = null;
  // A link to a pod (?b=) wins. Otherwise a plain /listen brings back the pod you were part-way
  // through, first in the feed, paused where you left it (lib/resume.ts).
  const plain = !sp.b && !topic && !tag && !sp.mode;
  const saved = plain ? parseResume((await cookies()).get(RESUME_COOKIE)?.value) : null;
  try {
    const pinId = sp.b ?? saved?.id ?? null;
    const [feed, first] = await Promise.all([
      store.feed({ mode, topic, tag, limit: 10 }),
      pinId ? store.blurb(pinId).catch(() => null) : Promise.resolve(null),
    ]);
    items = feed;
    if (first) {
      resumeMs = sp.b ? null : resumeFor(saved, first);
      if (sp.b || resumeMs !== null) {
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
      <Listener initial={items} initialMode={mode} initialTopic={topic} initialTag={tag} pinnedId={pinnedId} resumeMs={resumeMs}
        initialConversation={pinnedId && sp.b ? parseTab(sp.c) : null} />
    </>
  );
}

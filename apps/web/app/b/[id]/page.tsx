import { BRAND, formatCount, formatDuration, getTopic, tagLabel, nameOf } from '@poddn/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BlurbStage } from '@/components/BlurbStage';
import { AppNav } from '@/components/AppNav';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { JsonLd } from '@/components/JsonLd';
import { PodGate, SafetyMenu } from '@/components/safety/Safety';
import { Aurora, topicHue } from '@/components/Visuals';
import { resolveAudioUrl } from '@/lib/audio';
import { publicEnv } from '@/lib/env';
import { OG_BASE, podJsonLd } from '@/lib/seo';
import { getReadStore } from '@/lib/store';
import { ShareButton } from '@/components/ShareSheet';
import { Transcript } from '@/components/Transcript';
import { DeletePodButton } from '@/components/DeletePod';
import { Conversation } from '@/components/conversation/Conversation';

export const dynamic = 'force-dynamic';
type Params = Promise<{ id: string }>;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function load(id: string) {
  if (!UUID_RE.test(id)) return null;
  try {
    return await getReadStore().blurb(id);
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params;
  const b = await load(id);
  if (!b) return { title: 'Pod not found' };
  const who = nameOf(b.author, b.is_anonymous);
  const title = b.title ? `${who}: “${b.title}”` : `${who} on ${BRAND.name}`;
  const text = (b.transcript ?? b.caption ?? BRAND.shortPitch).trim();
  const description = text.length > 158 ? `${text.slice(0, 155).replace(/\s+\S*$/, '')}…` : text;
  const site = publicEnv().siteUrl;
  const audio = resolveAudioUrl(b.audio_url, site);
  return {
    title: title.length > 58 ? { absolute: title } : title,
    description,
    alternates: { canonical: `/b/${b.id}` },
    openGraph: {
      ...OG_BASE,
      title,
      description,
      type: 'music.song',
      url: `/b/${b.id}`,
      audio: audio ? [{ url: audio, type: 'audio/mp4' }] : undefined,
    },
    twitter: { card: 'summary_large_image', title, description },
    other: { 'al:ios:url': `poddn://blurb/${b.id}`, 'al:android:url': `poddn://blurb/${b.id}` },
  };
}

export default async function BlurbPage({ params }: { params: Params }) {
  const { id } = await params;
  const b = await load(id);
  if (!b) notFound();
  const store = getReadStore();
  const [replies, comments] = await Promise.all([
    store.replies(b.id).catch(() => []),
    store.comments(b.id).catch(() => []),
  ]);
  const topic = getTopic(b.topic);
  return (
    <>
      <SiteHeader />
      <main className="share-wrap">
        <JsonLd data={podJsonLd(b, resolveAudioUrl(b.audio_url, publicEnv().siteUrl))} />
        <h1 className="sr-only">{b.title ? `${nameOf(b.author, b.is_anonymous)}: ${b.title}` : `A pod by ${nameOf(b.author, b.is_anonymous)}`}</h1>
        <Aurora hue={topicHue(b.topic)} />
        <PodGate pod={b}>
        <div className="container share-grid">
          <BlurbStage blurb={b} orbSize={200} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="glass panel-block">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <h2>Transcript</h2>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <ShareButton pod={{ id: b.id, title: b.title, is_anonymous: b.is_anonymous, author: { handle: b.author.handle } }} />
                  <DeletePodButton id={b.id} />
                  <SafetyMenu blurb={b} />
                </div>
              </div>
              <Transcript text={b.transcript} />
              {(b.tags?.length ?? 0) > 0 && (
                <nav className="pod-tags" aria-label="Tags" style={{ marginTop: 14 }}>
                  {b.tags!.map((t) => <Link key={t} href={`/listen?tag=${encodeURIComponent(t)}`}>{tagLabel(t)}</Link>)}
                </nav>
              )}
              <p className="faint" style={{ margin: '14px 0 0', fontSize: 13.5 }}>
                {topic ? <Link href={`/listen?topic=${topic.slug}`} style={{ color: 'inherit' }}>{topic.name}</Link> : null}{topic ? ' · ' : ''}
                {formatDuration(b.duration_ms)} · {formatCount(b.listen_count)} listens · {formatCount(b.like_count)} likes
              </p>
            </div>
            <div className="glass panel-block" id="conversation">
              <h2>Conversation</h2>
              <Conversation pod={b} variant="inline" initialReplies={replies} initialComments={comments}
                initialTab={replies.length > 0 || comments.length === 0 ? 'voice' : 'comments'} />
            </div>
          </div>
        </div>
        </PodGate>
      </main>
      <SiteFooter />
      <AppNav />
    </>
  );
}

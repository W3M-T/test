import { BRAND, formatCount, formatDuration, getTopic, tagLabel, timeAgo, nameOf } from '@poddn/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BlurbStage } from '@/components/BlurbStage';
import { VerifiedIcon } from '@/components/Icons';
import { AppNav } from '@/components/AppNav';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { JsonLd } from '@/components/JsonLd';
import { SafetyMenu } from '@/components/safety/Safety';
import { Aurora, Avatar, topicHue } from '@/components/Visuals';
import { resolveAudioUrl } from '@/lib/audio';
import { publicEnv } from '@/lib/env';
import { podJsonLd } from '@/lib/seo';
import { getReadStore } from '@/lib/store';
import { ShareButton } from '@/components/ShareSheet';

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
        <div className="container share-grid">
          <BlurbStage blurb={b} orbSize={200} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="glass panel-block">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                <h2>Transcript</h2>
                <SafetyMenu blurb={b} />
              </div>
              <p className="transcript">{b.transcript ?? 'Transcript is being prepared…'}</p>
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
            <div className="glass panel-block">
              <h2>Join the conversation</h2>
              <p className="muted" style={{ marginTop: 0 }}>Reply with your own voice — on your phone, or just say “reply” on your glasses.</p>
              <div className="open-app">
                <a className="btn btn-primary" href={`poddn://blurb/${b.id}`}>Open in the app</a>
                <Link className="btn btn-glass" href={`/listen?b=${b.id}`}>Keep listening</Link>
                <ShareButton pod={{ id: b.id, title: b.title, is_anonymous: b.is_anonymous, author: { handle: b.author.handle } }} />
              </div>
            </div>
            <div className="glass panel-block" id="replies">
              <h2>{replies.length > 0 ? `Voice replies (${replies.length})` : 'Voice replies'}</h2>
              {replies.length === 0 && <p className="muted" style={{ margin: 0 }}>No voice replies yet. Be the first.</p>}
              {replies.map((r) => (
                <Link key={r.id} href={`/b/${r.id}`} className="reply-row">
                  <Avatar name={r.author.handle} seed={r.author.handle} size={36} anonymous={r.is_anonymous} src={r.author.avatar_url} />
                  <div className="body">
                    <div><b>{nameOf(r.author, r.is_anonymous)}</b> {r.author.is_verified && <VerifiedIcon size={14} />} <span className="t">· {formatDuration(r.duration_ms)} · <time dateTime={r.created_at} suppressHydrationWarning>{timeAgo(r.created_at)}</time></span></div>
                    <p>{r.title ?? r.transcript?.slice(0, 120)}</p>
                  </div>
                </Link>
              ))}
            </div>
            {comments.length > 0 && (
              <div className="glass panel-block">
                <h2>Comments</h2>
                {comments.map((c) => (
                  <div key={c.id} className="reply-row">
                    <Avatar name={c.author.handle} seed={c.author.handle} size={32} src={c.author.avatar_url} />
                    <div className="body">
                      <div><b>{nameOf(c.author)}</b> <span className="t">· <time dateTime={c.created_at} suppressHydrationWarning>{timeAgo(c.created_at)}</time>{c.source === 'alexa' ? ' · via Alexa' : ''}</span></div>
                      <p>{c.body}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </main>
      <SiteFooter />
      <AppNav />
    </>
  );
}

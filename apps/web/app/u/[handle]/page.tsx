import { BRAND, brandHue, formatCount, formatDuration, getTopic, profileLinks } from '@poddn/core';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, permanentRedirect } from 'next/navigation';
import { VerifiedIcon } from '@/components/Icons';
import { AppNav } from '@/components/AppNav';
import { JsonLd } from '@/components/JsonLd';
import { AnonymousPods, PendingPods, ProfileActions } from '@/components/profile/OwnerTools';
import { ProfileLinks } from '@/components/profile/ProfileLinks';
import { BlockGate } from '@/components/safety/Safety';
import { SiteFooter, SiteHeader } from '@/components/SiteChrome';
import { Aurora, Avatar } from '@/components/Visuals';
import { profileJsonLd } from '@/lib/seo';
import { getReadStore } from '@/lib/store';

export const dynamic = 'force-dynamic';
type Params = Promise<{ handle: string }>;
type Search = Promise<{ tab?: string }>;

/** A malformed escape (e.g. "/u/%E0") would throw; treat it as no such profile. */
function decodeHandle(raw: string): string {
  try {
    return decodeURIComponent(raw).replace(/^@/, '');
  } catch {
    return '';
  }
}

async function loadProfile(raw: string) {
  const handle = decodeHandle(raw);
  if (!/^[A-Za-z0-9_.]{3,24}$/.test(handle)) return null;
  try {
    return await getReadStore().profile(handle);
  } catch {
    return null;
  }
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const p = await loadProfile((await params).handle);
  if (!p) return { title: 'Profile not found' };
  return {
    title: `@${p.handle}`,
    description: p.bio ?? `Listen to @${p.handle} on ${BRAND.name}.`,
    alternates: { canonical: `/@${p.handle}` },
  };
}

export default async function ProfilePage({ params, searchParams }: { params: Params; searchParams: Search }) {
  const requested = decodeHandle((await params).handle);
  const p = await loadProfile(requested);
  if (!p) notFound();
  // Old usernames keep working: send them to the current one.
  if (p.handle.toLowerCase() !== requested.toLowerCase()) permanentRedirect(`/@${p.handle}`);
  const tab = (await searchParams).tab === 'replies' ? 'replies' : 'blurbs';
  const blurbs = await getReadStore().profileBlurbs(p.id, tab).catch(() => []);
  const hue = getTopic(p.topics[0])?.hue ?? brandHue;
  return (
    <>
      <SiteHeader />
      <main className="share-wrap">
        <JsonLd data={profileJsonLd(p, profileLinks(p).map((l) => l.url))} />
        <Aurora hue={hue} />
        <div className="container" style={{ position: 'relative', zIndex: 1, maxWidth: 760, padding: '32px 0 80px' }}>
          <section className="glass profile-head">
            <div className="profile-top">
              <Avatar name={p.handle} seed={p.handle} size={92} src={p.avatar_url} />
              <div className="stats">
                <div><b>{formatCount(p.blurb_count)}</b><span>Pods</span></div>
                <div><b>{formatCount(p.follower_count)}</b><span>Followers</span></div>
                <div><b>{formatCount(p.following_count)}</b><span>Following</span></div>
              </div>
            </div>
            <div>
              <h1>@{p.handle}{p.is_verified && <VerifiedIcon size={20} />}</h1>
              {p.bio && <p className="bio">{p.bio}</p>}
            </div>
            <ProfileLinks profile={p} handle={p.handle} />
            <ProfileActions profileId={p.id} handle={p.handle} initialFollow={!!p.viewer_follows} name={p.display_name} bio={p.bio} avatarUrl={p.avatar_url} website={p.website ?? null} socials={p.socials ?? null} />
            <div className="profile-tabs">
              <Link href={`/@${p.handle}`} className={tab === 'blurbs' ? 'active' : ''}>Pods</Link>
              <Link href={`/@${p.handle}?tab=replies`} className={tab === 'replies' ? 'active' : ''}>Replies</Link>
            </div>
          </section>
          {tab === 'blurbs' && <PendingPods profileId={p.id} />}
          {tab === 'blurbs' && <AnonymousPods profileId={p.id} />}
          <BlockGate profile={{ id: p.id, handle: p.handle, display_name: p.display_name }}>
            {blurbs.length === 0 ? (
              <p className="muted" style={{ textAlign: 'center', padding: 40 }}>Nothing here yet.</p>
            ) : (
              <div className="tiles">
                {blurbs.map((b) => {
                  const h = getTopic(b.topic)?.hue ?? brandHue;
                  return (
                    <Link key={b.id} href={`/b/${b.id}`} className="tile" style={{ ['--tile-bg' as string]: `radial-gradient(circle at 50% 30%, hsl(${h} 70% 35% / 0.22), #0C0C0E 75%)` }}>
                      <span className="rings" aria-hidden />
                      <span className="pill" style={{ alignSelf: 'flex-start', background: 'rgba(0,0,0,0.5)' }}>{getTopic(b.topic)?.name ?? 'Pod'}</span>
                      <span className="tt">{b.title ?? b.transcript?.slice(0, 90)}</span>
                      <span className="tm"><span>{formatDuration(b.duration_ms)}</span><span>♥ {formatCount(b.like_count)}</span></span>
                    </Link>
                  );
                })}
              </div>
            )}
          </BlockGate>
        </div>
      </main>
      <SiteFooter />
      <AppNav />
    </>
  );
}

'use client';
/**
 * The profile page is rendered for everyone (no viewer on the server), so "is this me?" is
 * decided here in the browser. On your own profile you get Record and Edit profile instead of
 * Follow, a private list of your pods that aren't live yet, with what's happening to each, and
 * a private list of your live anonymous pods (they never show on your public profile).
 */
import { formatDuration, getTopic, profileLinks, type ProfileSocials } from '@poddn/core';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { FollowButton } from '@/components/FollowButton';
import { MicIcon, SettingsIcon } from '@/components/Icons';
import { CareNotice } from '@/components/profile/CareNotice';
import { EditProfileButton } from '@/components/profile/EditProfile';
import { SafetyMenu } from '@/components/safety/Safety';
import { browserSupabase, clientIsDemo } from '@/lib/client-data';
import { isProfileBlocked, useBlocked, useViewerId } from '@/lib/use-viewer';
import { ago, ANONYMOUS_COLUMNS, PENDING_COLUMNS, PENDING_STATUSES, pendingStatus, PODS_LIVE_EVENT, visiblePending, wentLive, type AnonymousPod, type PendingPod } from '@/lib/pending';

const POLL_MS = 15_000;

export function ProfileActions({ profileId, handle, initialFollow, name, bio, avatarUrl, website, socials }: {
  profileId: string;
  handle: string;
  initialFollow: boolean;
  name: string;
  bio: string | null;
  avatarUrl: string | null;
  website: string | null;
  socials: ProfileSocials | null;
}) {
  const viewer = useViewerId();
  const blocked = isProfileBlocked(useBlocked(), profileId);
  const [saved, setSaved] = useState<string | null>(null);
  // "Edit profile" in Settings links here with ?edit=1 to open the editor straight away.
  const [editRequested, setEditRequested] = useState(false);
  const [openEditor, setOpenEditor] = useState(0);
  const hasLinks = profileLinks({ website, socials }).length > 0;
  useEffect(() => { setEditRequested(new URLSearchParams(window.location.search).get('edit') === '1'); }, []);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(null), 5000);
    return () => clearTimeout(t);
  }, [saved]);
  if (viewer === profileId) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div className="owner-actions">
          <Link href="/record" className="btn btn-primary" style={{ flex: 1 }}>
            <MicIcon size={18} /> Record<span className="owner-extra"> a pod</span>
          </Link>
          <EditProfileButton userId={profileId} handle={handle} name={name} bio={bio} avatarUrl={avatarUrl} website={website} socials={socials} onSaved={setSaved} autoOpen={editRequested} openSignal={openEditor} />
          <Link href="/settings" className="btn btn-glass settings-gear" aria-label="Settings" title="Settings">
            <SettingsIcon size={20} />
          </Link>
        </div>
        {saved && <span className="faint" role="status" style={{ fontSize: 13, textAlign: 'center' }}>{saved}</span>}
        {/* Only you see this: nobody else is shown an empty "Find me elsewhere". */}
        {!hasLinks && (
          <button type="button" className="add-links-nudge" onClick={() => setOpenEditor((n) => n + 1)}>
            <b>Add your website and socials</b>
            <span>So people who love a pod can find you elsewhere.</span>
          </button>
        )}
        <CareNotice />
      </div>
    );
  }
  // Hidden (not removed) while checking, so the card doesn't jump.
  return (
    <div style={{ visibility: viewer === undefined ? 'hidden' : 'visible', display: 'flex', gap: 10, alignItems: 'flex-start' }}>
      {/* Following someone you've blocked isn't possible, so don't offer it. */}
      <div style={{ flex: 1, minWidth: 0 }}>
        {!blocked && <FollowButton profileId={profileId} initial={initialFollow} name={name} viewerId={viewer} />}
      </div>
      <SafetyMenu profile={{ id: profileId, handle, display_name: name }} />
    </div>
  );
}

export function PendingPods({ profileId }: { profileId: string }) {
  const viewer = useViewerId();
  const router = useRouter();
  const [rows, setRows] = useState<PendingPod[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const processingIds = useRef<Set<string>>(new Set());

  useEffect(() => {
    const sb = clientIsDemo ? null : browserSupabase();
    if (!sb || viewer !== profileId) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const { data, error } = await sb.from('blurbs').select(PENDING_COLUMNS)
        .eq('author_id', profileId).in('status', [...PENDING_STATUSES])
        .order('created_at', { ascending: false }).limit(20);
      if (!live || error) return;
      const next = visiblePending((data ?? []) as PendingPod[]);
      // A pod that was processing and has left this list went live: re-render the public tiles
      // and reload "Your anonymous pods" (a client list the refresh doesn't touch).
      const someWentLive = wentLive(processingIds.current, next).length > 0;
      processingIds.current = new Set(next.filter((r) => r.status === 'processing').map((r) => r.id));
      setRows(next);
      setNow(Date.now());
      if (someWentLive) {
        router.refresh();
        window.dispatchEvent(new Event(PODS_LIVE_EVENT));
      }
      if (processingIds.current.size) timer = setTimeout(() => void load(), POLL_MS);
    };
    void load();
    return () => { live = false; if (timer) clearTimeout(timer); };
  }, [profileId, router, viewer]);

  if (!rows.length) return null;
  return (
    <section className="glass pending-pods" aria-labelledby="pending-title">
      <div className="pending-head">
        <h2 id="pending-title">Not live yet</h2>
        <span className="faint">Only you can see these</span>
      </div>
      <ul>
        {rows.map((r) => {
          const s = pendingStatus(r, now);
          return (
            <li key={r.id} className="pending-row">
              <div className="pending-top">
                <span className={`pending-chip ${s.tone}`}>{s.label}</span>
                {r.is_anonymous && <span className="anon-chip">Anonymous</span>}
                <span className="faint pending-meta">
                  {[getTopic(r.topic)?.name, formatDuration(r.duration_ms), ago(r.created_at, now)].filter(Boolean).join(' · ')}
                </span>
              </div>
              <p className="pending-caption">{r.caption?.trim() || 'Untitled pod'}</p>
              <p className="faint pending-detail">{s.detail}</p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function AnonymousPods({ profileId }: { profileId: string }) {
  const viewer = useViewerId();
  const [rows, setRows] = useState<AnonymousPod[]>([]);
  useEffect(() => {
    const sb = clientIsDemo ? null : browserSupabase();
    if (!sb || viewer !== profileId) return;
    let live = true;
    const load = () => void sb.from('blurbs').select(ANONYMOUS_COLUMNS)
      .eq('author_id', profileId).eq('is_anonymous', true).eq('status', 'ready')
      .order('created_at', { ascending: false }).limit(20)
      .then(({ data, error }) => { if (live && !error) setRows((data ?? []) as AnonymousPod[]); });
    load();
    // An anonymous pod you just posted shows up here as soon as it goes live.
    window.addEventListener(PODS_LIVE_EVENT, load);
    return () => { live = false; window.removeEventListener(PODS_LIVE_EVENT, load); };
  }, [profileId, viewer]);

  if (!rows.length) return null;
  const now = Date.now();
  return (
    <section className="glass pending-pods" aria-labelledby="anon-title">
      <div className="pending-head">
        <h2 id="anon-title">Your anonymous pods</h2>
        <span className="faint">Only you can see these are yours</span>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.id} className="pending-row">
            <Link href={`/b/${r.id}`} style={{ color: 'inherit', textDecoration: 'none', display: 'block' }}>
              <div className="pending-top">
                <span className="anon-chip">Anonymous</span>
                <span className="faint pending-meta">
                  {[getTopic(r.topic)?.name, formatDuration(r.duration_ms), ago(r.published_at ?? r.created_at, now)].filter(Boolean).join(' · ')}
                </span>
              </div>
              <p className="pending-caption">{r.title?.trim() || r.caption?.trim() || 'Untitled pod'}</p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

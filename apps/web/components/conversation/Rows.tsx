'use client';
/** Rows in the conversation panel: a voice reply, your own reply that's still processing, a comment. */
import { formatDuration, nameOf, timeAgo, type BlurbCard, type Comment } from '@poddn/core';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { CaptionLine } from '@/components/BlurbCardView';
import { DeletePodButton } from '@/components/DeletePod';
import { MoreIcon, PauseIcon, PlayIcon, VerifiedIcon } from '@/components/Icons';
import { BlockSheet, ReportSheet, SafetyMenu } from '@/components/safety/Safety';
import { Avatar } from '@/components/Visuals';
import { pendingStatus } from '@/lib/pending';
import type { PendingReply } from '@/lib/pending-replies';
import type { BlockTarget } from '@/lib/safety';

export function ReplyRow({ reply: r, playing, active, timeMs, onToggle, onToast, onBlocked, onDeleted }: {
  reply: BlurbCard;
  playing: boolean;
  /** This row is the one loaded in the player (playing or paused). */
  active: boolean;
  timeMs: number;
  onToggle: () => void;
  onToast: (message: string) => void;
  onBlocked: (target: BlockTarget) => void;
  onDeleted: () => void;
}) {
  const anonymous = r.is_anonymous && !r.viewer.is_author;
  const who = nameOf(r.author, anonymous);
  const progress = active && r.duration_ms > 0 ? Math.min(1, timeMs / r.duration_ms) : 0;
  return (
    <li className={`convo-row${active ? ' active' : ''}`}>
      <button type="button" className="convo-play" onClick={onToggle}
        aria-label={`${playing ? 'Pause' : 'Play'} reply from ${who}, ${formatDuration(r.duration_ms)}`}>
        {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
      </button>
      <div className="convo-body">
        <div className="convo-meta">
          <Avatar name={r.author.handle} seed={r.author.handle} size={22} anonymous={anonymous} src={r.author.avatar_url} />
          {anonymous || !r.author.handle ? <b>{who}</b> : <Link href={`/@${r.author.handle}`}><b>{who}</b></Link>}
          {r.author.is_verified && !anonymous && <VerifiedIcon size={13} />}
          <span className="t">· {formatDuration(r.duration_ms)} · <time dateTime={r.created_at} suppressHydrationWarning>{timeAgo(r.created_at)}</time></span>
        </div>
        {active
          ? <CaptionLine blurb={r} timeMs={timeMs} started={timeMs > 0 || playing} />
          : <p className="convo-text">{r.title ?? r.transcript?.slice(0, 140) ?? ''}</p>}
        {active && <div className="convo-progress" aria-hidden><span style={{ width: `${progress * 100}%` }} /></div>}
      </div>
      <div className="convo-actions">
        <Link href={`/b/${r.id}`} className="convo-open" aria-label={`Open the reply from ${who}`}>Open</Link>
        <DeletePodButton id={r.id} isAuthor={r.viewer.is_author} onToast={onToast} onDeleted={onDeleted} />
        <SafetyMenu blurb={r} onToast={onToast} onBlocked={onBlocked} />
      </div>
    </li>
  );
}

export function PendingReplyRow({ reply: r, playing, onToggle, onRetry }: {
  reply: PendingReply;
  playing: boolean;
  onToggle: () => void;
  /** Failed or removed: forget it and record again. */
  onRetry: () => void;
}) {
  const s = pendingStatus({ status: r.status === 'ready' ? 'processing' : r.status, created_at: r.createdAt, processing_error: r.error });
  return (
    <li className={`convo-row pending tone-${s.tone}`}>
      {r.url ? (
        <button type="button" className="convo-play" onClick={onToggle} aria-label={`${playing ? 'Pause' : 'Play'} your reply`}>
          {playing ? <PauseIcon size={18} /> : <PlayIcon size={18} />}
        </button>
      ) : <span className="convo-play placeholder" aria-hidden />}
      <div className="convo-body">
        <div className="convo-meta">
          <b>Your reply</b>
          <span className="t">· {formatDuration(r.durationMs)}{r.isAnonymous ? ' · anonymous' : ''}</span>
          <span className={`convo-status tone-${s.tone}`}>{r.status === 'processing' ? `${s.label}…` : s.label}</span>
        </div>
        <p className="convo-text faint">{r.status === 'processing' && s.tone === 'info' ? 'Usually live within a minute.' : s.detail}</p>
      </div>
      {(r.status === 'failed' || r.status === 'removed') && (
        <div className="convo-actions">
          <button type="button" className="btn btn-glass btn-sm" onClick={onRetry}>{r.status === 'failed' ? 'Record again' : 'Dismiss'}</button>
        </div>
      )}
    </li>
  );
}

export type LocalComment = Comment & { local?: 'sending' | 'failed' };

type CommentOpen = null | 'menu' | 'report' | 'block' | 'delete';

export function CommentRow({ comment: c, viewerId, canDelete, onDelete, onRetry, onDiscard, onToast, onBlocked }: {
  comment: LocalComment;
  viewerId: string | null | undefined;
  canDelete: boolean;
  onDelete: () => Promise<boolean>;
  onRetry: () => void;
  onDiscard: () => void;
  onToast: (message: string) => void;
  onBlocked: (target: BlockTarget) => void;
}) {
  const [open, setOpen] = useState<CommentOpen>(null);
  const [busy, setBusy] = useState(false);
  const wrap = useRef<HTMLDivElement | null>(null);
  const mine = !!viewerId && c.author.id === viewerId;
  const blockTarget: BlockTarget | null = c.author.id && !mine ? { kind: 'profile', profileId: c.author.id, handle: c.author.handle } : null;

  useEffect(() => {
    if (open !== 'menu') return;
    const onDown = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(null); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const hasMenu = !c.local && (canDelete || (!mine && !!viewerId));
  return (
    <li className={`convo-row comment${c.local ? ` local-${c.local}` : ''}${c.hidden ? ' hidden' : ''}`}
      aria-label={c.hidden ? `Your comment, hidden by moderation: ${c.body}` : undefined}>
      <Avatar name={c.author.handle} seed={c.author.handle || 'you'} size={30} src={c.author.avatar_url} />
      <div className="convo-body">
        <div className="convo-meta">
          {c.author.handle ? <Link href={`/@${c.author.handle}`}><b>{nameOf(c.author)}</b></Link> : <b>You</b>}
          {c.author.is_verified && <VerifiedIcon size={13} />}
          <span className="t">
            · {c.local === 'sending' ? 'Sending…' : <time dateTime={c.created_at} suppressHydrationWarning>{timeAgo(c.created_at)}</time>}
            {c.source === 'alexa' ? ' · via Alexa' : ''}
          </span>
        </div>
        <p className="convo-text">{c.body}</p>
        {c.hidden && <p className="convo-note warn">Hidden by moderation. Only you can see this.</p>}
        {c.local === 'failed' && (
          <p className="convo-note err">
            Couldn’t send.{' '}
            <button type="button" className="link-btn" onClick={onRetry}>Retry</button>{' · '}
            <button type="button" className="link-btn" onClick={onDiscard}>Discard</button>
          </p>
        )}
        {open === 'delete' && (
          <div className="convo-confirm" role="group" aria-label="Delete this comment?">
            <span>Delete this comment?</span>
            <button type="button" className="btn btn-glass btn-sm" onClick={() => setOpen(null)} disabled={busy} data-autofocus>Keep</button>
            <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={async () => {
              setBusy(true);
              const ok = await onDelete();
              setBusy(false);
              if (!ok) setOpen(null);
            }}>{busy ? 'Deleting…' : 'Delete'}</button>
          </div>
        )}
      </div>
      {hasMenu && (
        <div className="convo-actions safety" ref={wrap}>
          <button type="button" className="btn btn-glass btn-sm safety-trigger" aria-label="Comment options" aria-haspopup="menu"
            aria-expanded={open === 'menu'} onClick={() => setOpen(open === 'menu' ? null : 'menu')}
            onKeyDown={(e) => { if (e.key === 'Escape' && open === 'menu') { e.stopPropagation(); setOpen(null); } }}>
            <MoreIcon size={16} />
          </button>
          {open === 'menu' && (
            <div className="glass safety-pop" role="menu">
              {!mine && <button role="menuitem" onClick={() => setOpen('report')}>Report comment</button>}
              {blockTarget && <button role="menuitem" className="danger" onClick={() => setOpen('block')}>Block @{c.author.handle}</button>}
              {canDelete && <button role="menuitem" className="danger" onClick={() => setOpen('delete')}>Delete comment</button>}
            </div>
          )}
        </div>
      )}
      {open === 'report' && (
        <ReportSheet target="comment" id={c.id} label="this comment" onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); onToast(m); }} />
      )}
      {open === 'block' && blockTarget && (
        <BlockSheet target={blockTarget} onClose={() => setOpen(null)} onDone={(m) => { setOpen(null); onToast(m); onBlocked(blockTarget); }} />
      )}
    </li>
  );
}

import { activeSegmentIndex, formatCount, formatDuration, getTopic, timeAgo, topicColor, type BlurbCard, nameOf } from '@poddn/core';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { BookmarkIcon, ChatIcon, HeartIcon, PauseIcon, PlayIcon, ReplyIcon, ShareIcon, VerifiedIcon } from './Icons';
import { Avatar } from './Visuals';
import { Waveform } from './Waveform';
import { parentLabel } from '@/lib/visibility';

export interface CardProps {
  blurb: BlurbCard;
  timeMs: number;
  playing: boolean;
  following: boolean;
  onFollow?: () => void;
  onToggle?: () => void;
  onSeek?: (fraction: number) => void;
  showPlayButton?: boolean;
  /** Render a link around the author (disabled for anonymous). */
  linkAuthor?: boolean;
}

export function CaptionLine({ blurb, timeMs, started }: { blurb: BlurbCard; timeMs: number; started: boolean }) {
  const segs = blurb.transcript_segments;
  const idx = started ? activeSegmentIndex(segs, timeMs) : -1;
  if (idx < 0) {
    const preview = segs[0]?.text ?? blurb.transcript ?? '';
    return <p className="caption idle">{preview}</p>;
  }
  const prev = segs[idx - 1]?.text;
  // Not a live region: a line that changes every couple of seconds talks over a screen reader
  // (and over the pod itself). The whole transcript is on the page as ordinary text instead.
  return (
    <p className="caption">
      {prev && <span>{prev} </span>}
      <mark>{segs[idx]!.text}</mark>
    </p>
  );
}

export function GlassCard({ blurb: b, timeMs, playing, following, onFollow, onToggle, onSeek, showPlayButton, linkAuthor = true }: CardProps) {
  const topic = getTopic(b.topic);
  const dur = b.duration_ms;
  const progress = dur > 0 ? Math.min(1, timeMs / dur) : 0;
  const anonymous = b.is_anonymous && !b.viewer.is_author;
  const authorInner = (
    <>
      <Avatar name={b.author.handle} seed={b.author.handle} anonymous={anonymous} src={b.author.avatar_url} />
      <span className="who">
        <span className="name">
          <span>{nameOf(b.author, anonymous)}</span>
          {b.author.is_verified && <VerifiedIcon />}
        </span>
        <span className="meta">
          {anonymous && <>Posted anonymously ·{' '}</>}
          {/* Relative time differs between server render and hydration by design. */}
          <time dateTime={b.created_at} suppressHydrationWarning>{timeAgo(b.created_at)}</time>
        </span>
      </span>
    </>
  );
  return (
    <article className="glass card" aria-label={`Pod by ${nameOf(b.author, anonymous)}`}>
      <div className="author">
        {linkAuthor && !anonymous && b.author.handle ? (
          <Link href={`/@${b.author.handle}`} style={{ display: 'contents' }}>{authorInner}</Link>
        ) : authorInner}
        {!anonymous && !b.viewer.is_author && onFollow && (
          <button className={`follow${following ? ' on' : ''}`} onClick={onFollow} aria-pressed={following}>
            {following ? 'Following' : 'Follow'}
          </button>
        )}
      </div>
      <div className="chips">
        {topic && (
          <span className="pill">
            <span className="dot" style={{ background: topicColor(b.topic) }} />
            {topic.name}
          </span>
        )}
        <span className="pill">{formatDuration(dur)}</span>
        {b.parent && (() => {
          const label = parentLabel(b.parent, b.is_duet);
          return (
            <span className="replying">
              <ReplyIcon size={14} /> {label.prefix}{label.handle && <> <b>@{label.handle}</b></>}
            </span>
          );
        })()}
      </div>
      {b.title && <h2 className="quote">{b.title}</h2>}
      <CaptionLine blurb={b} timeMs={timeMs} started={timeMs > 0 || playing} />
      <div className="play-row">
        {showPlayButton && (
          <button className="play-btn" onClick={onToggle} aria-label={playing ? 'Pause' : 'Play'}>
            {playing ? <PauseIcon /> : <PlayIcon />}
          </button>
        )}
        <div className="wave-wrap">
          <Waveform peaks={b.waveform} progress={progress} onSeek={onSeek} />
          <div className="timing">
            <span>{formatDuration(timeMs)}</span>
            <span>{formatDuration(dur)}</span>
          </div>
        </div>
      </div>
    </article>
  );
}

export interface RailProps {
  blurb: BlurbCard;
  liked: boolean;
  saved: boolean;
  likeCount: number;
  onLike: () => void;
  onSave: () => void;
  onShare: () => void;
  /** Opens the conversation on Voice, to hear replies and record one. */
  onReply?: () => void;
  onComments: () => void;
  /** Report / block menu, last in the rail. */
  more?: ReactNode;
}

export function ActionRail({ blurb, liked, saved, likeCount, onLike, onSave, onShare, onReply, onComments, more }: RailProps) {
  return (
    <div className="rail" aria-label="Actions">
      <button className={liked ? 'on' : ''} onClick={onLike} aria-pressed={liked} aria-label="Like">
        <span className="bubble"><HeartIcon filled={liked} /></span>
        <span className="count">{formatCount(likeCount)}</span>
      </button>
      {onReply && (
        <button onClick={onReply} aria-label={blurb.reply_count > 0 ? `Voice replies, ${blurb.reply_count}. Reply with your voice` : 'Reply with your voice'}>
          <span className="bubble"><ReplyIcon /></span>
          <span className="count">{blurb.reply_count > 0 ? formatCount(blurb.reply_count) : 'Reply'}</span>
        </button>
      )}
      <button onClick={onComments} aria-label={`Comments, ${blurb.comment_count}`}>
        <span className="bubble"><ChatIcon /></span>
        <span className="count">{formatCount(blurb.comment_count)}</span>
      </button>
      <button onClick={onShare} aria-label="Share">
        <span className="bubble"><ShareIcon /></span>
        <span className="count">{formatCount(blurb.share_count)}</span>
      </button>
      <button className={`save${saved ? ' on' : ''}`} onClick={onSave} aria-pressed={saved} aria-label="Save">
        <span className="bubble"><BookmarkIcon filled={saved} /></span>
        <span className="count">{saved ? 'Saved' : 'Save'}</span>
      </button>
      {more}
    </div>
  );
}

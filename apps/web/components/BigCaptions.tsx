'use client';
/**
 * The feed's "big captions" pod: a speaker in the topic colour that moves with the voice, the
 * words a few at a time in large type under it, who's talking at the bottom left, and the waveform
 * as a thin scrubber. With the sound off (how the feed starts for someone new) the captions are the
 * pod; with it on they follow the voice.
 *
 * Line breaking and timing come from @poddn/core (big-captions.ts), the same as the phone app.
 */
import {
  CAPTION_LINE_CHARS, captionAt, captionChunks, captionWidth, formatDuration, nameOf, needsFallbackFont, timeAgo,
  type BlurbCard, type CaptionChunk, type CaptionSize,
} from '@poddn/core';
import Link from 'next/link';
import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { onCaptionSize, readCaptionSize } from '@/lib/resume';
import { useSpeakerMotion } from '@/lib/use-speaker-motion';
import { parentLabel } from '@/lib/visibility';
import { PlayIcon, ReplayIcon, ReplyIcon, SoundOffIcon, SoundOnIcon, VerifiedIcon } from './Icons';
import { Speaker } from './Speaker';
import { Avatar, topicHue } from './Visuals';
import { Waveform } from './Waveform';

/** Your caption size (Settings → Listening). Standard until the browser's storage has been read. */
export function useCaptionSize(): CaptionSize {
  const [size, setSize] = useState<CaptionSize>('standard');
  useEffect(() => {
    const read = () => setSize(readCaptionSize());
    read();
    return onCaptionSize(read);
  }, []);
  return size;
}

/** The phrases for a pod at a caption size (none when captions are off or there's no transcript). */
export function useCaptionChunks(blurb: BlurbCard, size: CaptionSize): CaptionChunk[] {
  return useMemo(
    () => (size === 'off' ? [] : captionChunks(blurb.transcript_segments, { lineChars: CAPTION_LINE_CHARS[size] })),
    [blurb.transcript_segments, size],
  );
}

/**
 * One phrase, big. Words already said are white, the one being said is picked out, the rest wait
 * in grey. With reduced motion (see globals.css) nothing sweeps: the whole phrase is white and
 * phrases simply swap. Hidden from screen readers, which get the full transcript instead.
 */
export const BigCaption = memo(function BigCaption({ chunk, word, size, idle }: {
  chunk: CaptionChunk;
  /** Index of the word being said, -1 before the phrase starts. */
  word: number;
  size: Exclude<CaptionSize, 'off'>;
  /** Not started yet: the first phrase, waiting. */
  idle?: boolean;
}) {
  const lineChars = CAPTION_LINE_CHARS[size];
  // A line wider than the size allows (one very long word) shrinks to fit rather than spilling.
  const widest = Math.max(...chunk.lines.map((l) => captionWidth(l.reduce((t, w, i) => t + (i === 0 || w.glue ? '' : ' ') + w.text, ''))));
  const fit = widest > lineChars ? Math.max(0.5, lineChars / widest) : 1;
  let n = -1;
  return (
    <p
      className={`bigcap ${size}${idle ? ' idle' : ''}${needsFallbackFont(chunk.text) ? ' intl' : ''}`}
      style={fit < 1 ? ({ '--fit': fit.toFixed(3) } as React.CSSProperties) : undefined}
      aria-hidden
    >
      {chunk.lines.map((line, li) => (
        <span className="l" key={li}>
          {line.map((w, wi) => {
            n += 1;
            const state = idle ? 'next' : n < word ? 'said' : n === word ? 'now' : 'next';
            return <span key={wi} className={state}>{wi > 0 && !w.glue ? ' ' : ''}{w.text}</span>;
          })}
        </span>
      ))}
    </p>
  );
});

/** Beside Follow: "Tap for sound" while it's off. Once it's on, a small speaker (with "Sound on" for a
 *  moment) that turns it off again. Either way the choice sticks for every pod after this one. */
export function SoundPill({ on, justOn, onTap }: { on: boolean; justOn: boolean; onTap: () => void }) {
  return (
    <button type="button" className={`sound-pill ${on ? 'on' : 'off'}${on && !justOn ? ' icon' : ''}`} onClick={onTap} aria-pressed={on}
      aria-label={on ? 'Sound on. Turn sound off' : 'Tap for sound'} title={on ? 'Sound on (M)' : 'Tap for sound (M)'}>
      {on ? <SoundOnIcon size={18} /> : <SoundOffIcon size={18} />}
      {!on ? 'Tap for sound' : justOn ? 'Sound on' : null}
    </button>
  );
}

const STATUS_LABEL: Record<string, string> = { processing: 'Processing…', held: 'In review', failed: 'Couldn’t process', removed: 'Removed' };

/** Bottom left: Follow and the sound pill on one line, then who's talking, then the title. The topic is
 *  a dot on its category at the top, and the length is at the end of the waveform. */
export function PodInfo({ blurb: b, following, onFollow, sound }: { blurb: BlurbCard; following: boolean; onFollow?: () => void; sound?: ReactNode }) {
  const anonymous = b.is_anonymous && !b.viewer.is_author;
  const parent = b.parent ? parentLabel(b.parent, b.is_duet) : null;
  const canFollow = !anonymous && !b.viewer.is_author && !!onFollow;
  const who = (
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
          {b.status !== 'ready' && <> · <span className="status">{STATUS_LABEL[b.status] ?? b.status}</span></>}
        </span>
      </span>
    </>
  );
  return (
    <div className="pod-info">
      {(canFollow || sound) && (
        <div className="pod-actions">
          {canFollow && (
            <button className={`follow${following ? ' on' : ''}`} onClick={onFollow} aria-pressed={following} aria-label={`${following ? 'Following' : 'Follow'} ${nameOf(b.author, false)}`}>
              {following ? 'Following' : 'Follow'}
            </button>
          )}
          {sound}
        </div>
      )}
      <div className="author">
        {!anonymous && b.author.handle ? <Link href={`/@${b.author.handle}`} className="author-link">{who}</Link> : <span className="author-link">{who}</span>}
      </div>
      {parent && (
        <span className="replying">
          <ReplyIcon size={14} /> {parent.prefix}{parent.handle && <> <b>@{parent.handle}</b></>}
        </span>
      )}
      {b.title && <h2 className="pod-title">{b.title}</h2>}
    </div>
  );
}

export interface BigStageProps {
  blurb: BlurbCard;
  /** This pod or a neighbour is on screen: only these keep a speaker, so a long feed stays light. */
  near: boolean;
  timeMs: number;
  playing: boolean;
  /** The pod has been started (it may be paused). Before that the first phrase waits. */
  started: boolean;
  /** Sound is off: the captions are running on their own. */
  silent: boolean;
  /** Show the pill and allow tapping for sound (not on headsets and other audio-led set-ups). */
  canMute: boolean;
  /** "Sound on" is showing for a moment after it was turned on. */
  justOn: boolean;
  /** A silent pod has reached its end: the end card. */
  ended: boolean;
  size: CaptionSize;
  following: boolean;
  onToggle: () => void;
  onSound: (on: boolean) => void;
  onReplay: () => void;
  onFollow: () => void;
  onSeek?: (fraction: number) => void;
}

/** Everything on a feed page except the background, the action rail and hold-to-speed. */
export function BigStage(p: BigStageProps) {
  const b = p.blurb;
  const chunks = useCaptionChunks(b, p.size);
  const dur = b.duration_ms;
  const progress = dur > 0 ? Math.min(1, p.timeMs / dur) : 0;
  const at = captionAt(chunks, p.timeMs, p.started);
  const ready = b.status === 'ready';
  const size = p.size === 'off' ? 'standard' : p.size;
  const anonymous = b.is_anonymous && !b.viewer.is_author;
  const name = nameOf(b.author, anonymous);
  const motion = useSpeakerMotion(b, p.started && ready, !p.silent);
  return (
    <>
      <div
        className={`cap-zone${p.playing ? ' playing' : ''}${p.silent ? ' silent' : ''}`}
        onClick={p.ended && !p.silent ? undefined : p.onToggle}
        role="button"
        tabIndex={0}
        aria-label={p.silent ? `Turn the sound on for this pod by ${name}` : p.playing ? `Pause this pod by ${name}` : `Play this pod by ${name}`}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); p.onToggle(); } }}
      >
        {p.near && <Speaker hue={topicHue(b.topic)} motion={motion} timeMs={p.timeMs} playing={p.playing}>
          {/* Sound off with nothing to read: it's waiting for sound, and the pill says so. */}
          {p.started && !p.playing && !p.ended && ready && (at.chunk || !p.silent) && <span className="cap-paused" aria-hidden><PlayIcon size={30} /></span>}
        </Speaker>}
        <div className={`cap-words ${size}`}>
        {p.ended ? (
          // Sound off: a tap on the card (not Replay) is still "tap for sound", from the start.
          <div className="end-card">
            <button type="button" className="btn btn-glass btn-sm" onClick={(e) => { e.stopPropagation(); p.onReplay(); }}><ReplayIcon size={16} /> Replay</button>
            <span className="end-next">Swipe for next</span>
          </div>
        ) : at.chunk && ready ? (
          <BigCaption chunk={at.chunk} word={at.word} size={size} idle={!p.started} />
        ) : (
          <div className="cap-fallback">
            {b.title && <p className="end-quote">{b.title}</p>}
            {!ready
              ? <span className="end-next">{STATUS_LABEL[b.status] ?? 'Not ready yet'}</span>
              : p.silent && <span className="end-next">{p.size === 'off' ? 'Captions are off' : 'Captions aren’t ready for this one'}</span>}
          </div>
        )}
        </div>
      </div>
      <PodInfo blurb={b} following={p.following} onFollow={p.onFollow}
        sound={p.canMute && ready ? <SoundPill on={!p.silent} justOn={p.justOn} onTap={() => p.onSound(p.silent)} /> : undefined} />
      <div className={`scrub${p.silent ? '' : ' loud'}`}>
        <Waveform peaks={b.waveform} progress={progress} bars={64} onSeek={p.onSeek} />
        <div className="timing">
          <span>{formatDuration(p.timeMs)}</span>
          <span>{formatDuration(dur)}</span>
        </div>
      </div>
      {/* Screen readers: the whole transcript as ordinary text. Nothing here updates as the pod plays. */}
      {b.transcript && <p className="sr-only">Transcript: {b.transcript}</p>}
    </>
  );
}

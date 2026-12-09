'use client';

import type { BlurbCard } from '@poddn/core';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { resolveAudioUrl } from '@/lib/audio';
import { loginHref } from '@/lib/auth';
import { setFollow } from '@/lib/client-data';
import { useHoldToSpeed } from '@/lib/use-hold-to-speed';
import { usePlayback } from '@/lib/use-playback';
import { useViewerPod } from '@/lib/use-viewer';
import { GlassCard } from './BlurbCardView';
import { HoldSpeedPill } from './HoldSpeedPill';
import { ampAt, Aurora, topicHue, VoiceOrb } from './Visuals';

/** A single playable blurb on its glass stage (landing hero, share page). */
export function BlurbStage({ blurb: served, badge, orbSize = 220 }: { blurb: BlurbCard; badge?: string; orbSize?: number }) {
  const [loaded, setLoaded] = useState(false);
  const [viewerState, setViewerState] = useState(served.viewer);
  const blurb = viewerState === served.viewer ? served : { ...served, viewer: viewerState };
  const [following, setFollowing] = useState(served.viewer.following);
  const [note, setNote] = useState<'signin' | 'error' | null>(null);
  const touched = useRef(false);
  // Pages are rendered without a viewer: read yours (following, is this mine) in the browser.
  const mine = useViewerPod(served.id);
  useEffect(() => {
    if (!mine) return;
    setViewerState(mine.viewer);
    if (!touched.current) setFollowing(mine.viewer.following);
  }, [mine]);
  const { state, load, toggle, seek, play, pause, setRate } = usePlayback();
  // Hold the orb or the card (not its buttons or waveform) for 2× until release, once it's loaded.
  const hold = useHoldToSpeed({ enabled: loaded, playing: state.playing, rate: 1, setRate, play, pause });
  const hue = topicHue(blurb.topic);
  const progress = blurb.duration_ms > 0 ? state.timeMs / blurb.duration_ms : 0;
  const anonymous = blurb.is_anonymous && !blurb.viewer.is_author;

  const onToggle = () => {
    if (!loaded) {
      load(resolveAudioUrl(blurb.audio_url), blurb.duration_ms, true);
      setLoaded(true);
    } else toggle();
  };

  return (
    <div className="stage-frame">
      <Aurora hue={hue} />
      {badge && (
        <div className="live-badge">
          <span className="pill"><span className="live-dot" />{badge}</span>
        </div>
      )}
      <div className="stage-inner hold-zone" {...hold.handlers}>
        <HoldSpeedPill holding={hold.holding} />
        <div className="orb-wrap">
          <VoiceOrb amp={ampAt(blurb.waveform, progress, state.playing)} hue={hue} label={anonymous ? '' : blurb.author.handle} size={orbSize} anonymous={anonymous} photo={blurb.author.avatar_url} />
        </div>
        <GlassCard
          blurb={blurb}
          timeMs={state.timeMs}
          playing={state.playing}
          following={following}
          showPlayButton
          onToggle={onToggle}
          onSeek={(f) => {
            if (!loaded) {
              load(resolveAudioUrl(blurb.audio_url), blurb.duration_ms, true);
              setLoaded(true);
            }
            seek(f * blurb.duration_ms);
          }}
          onFollow={() => {
            const next = !following;
            touched.current = true;
            setFollowing(next);
            setNote(null);
            if (blurb.author.id) void setFollow(blurb.author.id, next, blurb.id).then((r) => {
              if (r === 'signin' || r === 'error') { setFollowing(!next); setNote(r); }
            });
          }}
        />
        {note && (
          <p className="faint stage-note" role="status">
            {note === 'signin'
              ? <><Link href={loginHref(`/b/${blurb.id}`)}>Log in</Link> to follow people.</>
              : 'That didn’t work. Try again.'}
          </p>
        )}
      </div>
    </div>
  );
}

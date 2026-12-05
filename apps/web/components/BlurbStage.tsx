'use client';

import type { BlurbCard } from '@poddn/core';
import { useState } from 'react';
import { resolveAudioUrl } from '@/lib/audio';
import { setFollow } from '@/lib/client-data';
import { usePlayback } from '@/lib/use-playback';
import { GlassCard } from './BlurbCardView';
import { ampAt, Aurora, topicHue, VoiceOrb } from './Visuals';

/** A single playable blurb on its glass stage (landing hero, share page). */
export function BlurbStage({ blurb, badge, orbSize = 220 }: { blurb: BlurbCard; badge?: string; orbSize?: number }) {
  const [loaded, setLoaded] = useState(false);
  const [following, setFollowing] = useState(blurb.viewer.following);
  const { state, load, toggle, seek } = usePlayback();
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
      <div className="stage-inner">
        <div className="orb-wrap">
          <VoiceOrb amp={ampAt(blurb.waveform, progress, state.playing)} hue={hue} label={anonymous ? '' : blurb.author.display_name} size={orbSize} anonymous={anonymous} photo={blurb.author.avatar_url} />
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
            setFollowing(next);
            if (blurb.author.id) void setFollow(blurb.author.id, next, blurb.id).then((r) => { if (r === 'signin' || r === 'error') setFollowing(!next); });
          }}
        />
      </div>
    </div>
  );
}

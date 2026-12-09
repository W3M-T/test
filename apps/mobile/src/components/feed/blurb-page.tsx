/**
 * One full-screen pod, laid out like poddn.com/listen ("big captions"): the topic glow behind, the
 * words a few at a time in large type in the middle, who's talking at the bottom left, the action
 * rail on the right and the waveform as a thin scrubber under it all.
 *
 * With the sound off (how the feed starts on first launch) the captions are the pod: they run on
 * a clock, nothing is downloaded, and "Tap for sound" sits under them. With it on they follow the
 * voice. A pod read silently ends on a card (Replay, Swipe for next) instead of moving on.
 *
 * Swipe for the next voice. Tap for sound while it's off, tap to pause once it's on, double-tap to
 * like (an app extra). Hold a finger on the
 * pod to play it at 2× until you let go; only the waveform moves time.
 */
import { captionAt, podTap, type BlurbCard } from '@poddn/core';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import { Aurora } from '@/components/ui/aurora';
import { Icon } from '@/components/ui/icon';
import { SiteIcon } from '@/components/ui/site-icons';
import { useReduceMotion, useScreenReader } from '@/hooks/use-accessibility';
import { useActions } from '@/hooks/use-actions';
import { useHoldToSpeed } from '@/hooks/use-hold-to-speed';
import { useSafety } from '@/hooks/use-safety';
import { useCardView } from '@/lib/card-store';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useSession } from '@/providers/session';
import { useSettings } from '@/providers/settings';
import { colors, fonts } from '@/theme';
import { ActionRail, railButtons, railHeight, railSizeFor } from './action-rail';
import { BigCaption, CaptionFallback, EndCard, SoundButton, SoundPill, useCaptionChunks, useJustTurnedOn } from './big-caption';
import { PodInfo, Scrubber } from './pod-info';
import { SpeedPill } from './speed-pill';

/** Room the feed header (tabs and the category row) takes below the safe area. */
export const FEED_HEADER_HEIGHT = 100;

export const BlurbPage = memo(function BlurbPage({
  card, height, active, topInset, bottomInset, headerHeight = FEED_HEADER_HEIGHT,
}: {
  card: BlurbCard;
  height: number;
  active: boolean;
  topInset: number;
  /** Space kept clear at the bottom (the tab bar and the safe area). */
  bottomInset: number;
  /** Space kept clear under the safe area at the top. */
  headerHeight?: number;
}) {
  const view = useCardView(card);
  const actions = useActions();
  const safety = useSafety();
  const controls = usePlayerControls();
  const player = usePlayer();
  const { profile } = useSession();
  const [burst, setBurst] = useState(0);
  const [capWidth, setCapWidth] = useState(0);
  const { captionSize } = useSettings();
  const screenReader = useScreenReader();
  const still = useReduceMotion();
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const positionMs = active ? player.positionMs : 0;
  const durationMs = active && player.durationMs > 0 ? player.durationMs : card.duration_ms;
  const progress = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;
  const playing = active && player.playing;
  // Sound is on or off for the whole feed, so every page shows the same thing as it swipes in.
  const silent = player.silent;
  const ended = active && player.ended;
  const started = active && (positionMs > 0 || playing);
  const chunks = useCaptionChunks(card, captionSize);
  const at = captionAt(chunks, positionMs, started);
  const justOn = useJustTurnedOn(silent, active);
  const mine = card.viewer.is_author || (!!profile && card.author.id === profile.id);
  const anonymous = card.is_anonymous && !mine;
  const compact = height < 740;
  const hold = useHoldToSpeed({ enabled: active, playing });

  // The rail runs from just above the tab bar up to the category row; on short phones its
  // bubbles shrink to fit, and on very short ones it folds into the card as a row.
  const buttons = railButtons(mine);
  // The sound button sits above it, at the right of the category row.
  const railSpace = height - bottomInset - 4 - (topInset + headerHeight + (player.audioFirst ? -40 : 8));
  const railSize = Math.max(40, Math.min(50, railSizeFor(railSpace, buttons)));
  const railLayout = railSpace >= railHeight(40, buttons) ? 'column' : 'row';
  const rail = (layout: 'column' | 'row') => (
    <ActionRail
      card={view}
      mine={mine}
      size={railSize}
      layout={layout}
      onLike={() => actions.like(card)}
      onReply={() => actions.reply(card)}
      onComments={() => actions.openComments(card)}
      onShare={() => actions.share(card)}
      onSave={() => actions.save(card)}
      onDelete={() => safety.deletePod(card)}
      onMore={() => safety.blurbMenu(card)}
    />
  );

  // Single tap = play/pause, double tap = like (with a heart burst).
  const onSurfacePress = () => {
    const now = Date.now();
    if (now - lastTap.current < 280) {
      if (tapTimer.current) clearTimeout(tapTimer.current);
      tapTimer.current = null;
      lastTap.current = 0;
      setBurst((b) => b + 1);
      actions.like(card, true);
      return;
    }
    lastTap.current = now;
    tapTimer.current = setTimeout(() => {
      tapTimer.current = null;
      if (!active) return;
      // Sound off: a tap on the pod is "tap for sound", the same as the pill (and on the end
      // card it starts the pod over, with sound). Sound on: pause or play.
      const tap = podTap({ silent, ended });
      if (tap === 'toggle') return controls.toggle();
      if (tap === 'sound_on_replay') controls.seek(0);
      controls.setSound(true);
    }, 280);
  };

  const beside = railLayout === 'column' && styles.besideRail;

  return (
    <View style={{ height }}>
      <Aurora topic={card.topic} active={active} />

      <View style={[styles.stage, { paddingTop: topInset + headerHeight, paddingBottom: bottomInset }]}>
        <Pressable
          style={[styles.capZone, beside]}
          onLayout={(e) => setCapWidth(e.nativeEvent.layout.width)}
          onPress={onSurfacePress}
          {...hold.pressProps}
          accessibilityRole="button"
          accessibilityLabel={silent ? 'Turn sound on' : playing ? 'Pause' : 'Play'}
          accessibilityHint="Double tap quickly to like"
        >
          {ended ? (
            <EndCard title={card.title} onReplay={controls.replay} />
          ) : screenReader ? (
            // Screen readers: the whole transcript as still text (the pod plays with sound), not
            // captions that change under the reader.
            <ScrollView style={styles.transcript} contentContainerStyle={styles.transcriptBody}>
              <Text style={styles.transcriptText} accessibilityLabel={`Transcript. ${card.transcript ?? card.title ?? ''}`}>
                {card.transcript ?? card.title ?? ''}
              </Text>
            </ScrollView>
          ) : at.chunk && captionSize !== 'off' && capWidth > 0 ? (
            <BigCaption chunk={at.chunk} word={at.word} size={captionSize} width={capWidth} idle={!started} dimmed={started && !playing} still={still} />
          ) : capWidth > 0 ? (
            <CaptionFallback
              title={card.title}
              note={!silent ? null : captionSize === 'off' ? 'Captions are off' : 'Captions aren’t ready for this one'}
            />
          ) : null}
          {started && !playing && !ended && !(active && player.narrating) && (!silent || !!at.chunk) && (
            <View style={styles.paused} pointerEvents="none"><SiteIcon name="play" size={28} color={colors.text} /></View>
          )}
          {active && player.narrating && (
            <Animated.View entering={FadeIn} exiting={FadeOut} style={styles.narrating}>
              <Icon name="speaker" size={14} color={colors.textSecondary} />
              <Text style={styles.narratingText}>Announcing…</Text>
            </Animated.View>
          )}
          <SpeedPill visible={hold.holding} />
          {burst > 0 && (
            <Animated.View key={burst} entering={ZoomIn.springify().damping(9)} exiting={FadeOut.duration(500)} style={styles.burst} pointerEvents="none">
              <BurstHeart onDone={() => setBurst(0)} />
            </Animated.View>
          )}
        </Pressable>

        {!player.audioFirst && (
          <View style={[styles.soundRow, beside]}>
            {silent ? <SoundPill on={false} onPress={() => controls.setSound(true)} /> : justOn ? <SoundPill on onPress={() => {}} /> : null}
          </View>
        )}

        <View style={beside}><PodInfo card={card} compact={compact} /></View>
        <View style={beside}>
          <Scrubber card={card} positionMs={positionMs} durationMs={durationMs} onSeek={active ? (f) => controls.seek(f * durationMs) : undefined} />
        </View>
        {railLayout === 'row' && rail('row')}
      </View>

      {!player.audioFirst && (
        <View style={[styles.speaker, { top: topInset + headerHeight - 38 }]}>
          <SoundButton on={!silent} onPress={() => controls.setSound(silent)} />
        </View>
      )}

      {railLayout === 'column' && (
        <View style={[styles.railWrap, { bottom: bottomInset + 4 }]}>{rail('column')}</View>
      )}
    </View>
  );
});

function BurstHeart({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 650);
    return () => clearTimeout(t);
  }, [onDone]);
  return <SiteIcon name="heart" size={110} color={colors.accent} filled />;
}

const styles = StyleSheet.create({
  stage: { flex: 1, paddingHorizontal: 16, gap: 14, justifyContent: 'flex-end' },
  capZone: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center' },
  paused: {
    position: 'absolute', alignSelf: 'center', width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)',
  },
  soundRow: { minHeight: 46, alignItems: 'center', justifyContent: 'center' },
  transcript: { alignSelf: 'stretch', flexGrow: 0 },
  transcriptBody: { paddingVertical: 8 },
  transcriptText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 19, lineHeight: 27 },
  narrating: { position: 'absolute', bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  narratingText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 13 },
  burst: { position: 'absolute', alignSelf: 'center' },
  railWrap: { position: 'absolute', right: 12 },
  speaker: { position: 'absolute', right: 14 },
  besideRail: { marginRight: 66 },
});

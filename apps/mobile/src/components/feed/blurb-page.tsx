/**
 * One full-screen pod, laid out like poddn.com/listen: topic-tinted aurora behind, the voice orb
 * in the middle, the glass card at the bottom and the action rail on the right.
 * Swipe for the next voice. Double-tap anywhere off the card to like (an app extra). Hold a finger
 * on the pod (the orb or the card) to hear it at 2× until you let go; only the waveform moves time.
 */
import type { BlurbCard } from '@poddn/core';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import { Aurora } from '@/components/ui/aurora';
import { Icon } from '@/components/ui/icon';
import { SiteIcon } from '@/components/ui/site-icons';
import { useActions } from '@/hooks/use-actions';
import { useHoldToSpeed } from '@/hooks/use-hold-to-speed';
import { useSafety } from '@/hooks/use-safety';
import { useCardView } from '@/lib/card-store';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useSession } from '@/providers/session';
import { colors, fonts } from '@/theme';
import { ActionRail, railButtons, railHeight, railSizeFor } from './action-rail';
import { PodCard } from './pod-card';
import { SpeedPill } from './speed-pill';
import { VoiceOrb } from './voice-orb';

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
  const [orbRoom, setOrbRoom] = useState(0);
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const positionMs = active ? player.positionMs : 0;
  const durationMs = active && player.durationMs > 0 ? player.durationMs : card.duration_ms;
  const progress = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;
  const playing = active && player.playing;
  const peakIndex = Math.min(card.waveform.length - 1, Math.floor(progress * card.waveform.length));
  const level = card.waveform[Math.max(0, peakIndex)] ?? 0.3;
  const mine = card.viewer.is_author || (!!profile && card.author.id === profile.id);
  const anonymous = card.is_anonymous && !mine;
  const compact = height < 740;
  const hold = useHoldToSpeed({ enabled: active, playing });

  // The rail runs from just above the tab bar up to the category row; on short phones its
  // bubbles shrink to fit, and on very short ones it folds into the card as a row.
  const buttons = railButtons(mine);
  const railSpace = height - bottomInset - 4 - (topInset + 60);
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
      if (active) controls.toggle();
    }, 280);
  };

  const toggle = () => {
    if (active) controls.toggle();
  };

  return (
    <View style={{ height }}>
      <Aurora topic={card.topic} active={active} />

      <View style={[styles.stage, { paddingTop: topInset + headerHeight, paddingBottom: bottomInset }]}>
        <Pressable
          style={styles.orbWrap}
          onLayout={(e) => setOrbRoom(Math.min(e.nativeEvent.layout.height, e.nativeEvent.layout.width))}
          onPress={onSurfacePress}
          {...hold.pressProps}
          accessibilityRole="button"
          accessibilityLabel={playing ? 'Pause' : 'Play'}
          accessibilityHint="Double tap quickly to like"
        >
          {orbRoom >= 96 && <VoiceOrb author={card.author} topic={card.topic} level={level} playing={playing} anonymous={anonymous} size={orbSize(orbRoom)} />}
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

        <PodCard
          card={card}
          positionMs={positionMs}
          durationMs={durationMs}
          playing={playing}
          compact={compact}
          onToggle={toggle}
          onSeek={active ? (f) => controls.seek(f * durationMs) : undefined}
          hold={hold.pressProps}
          style={railLayout === 'column' && styles.cardBesideRail}
        >
          {railLayout === 'row' && rail('row')}
        </PodCard>
      </View>

      {railLayout === 'column' && (
        <View style={[styles.railWrap, { bottom: bottomInset + 4 }]}>{rail('column')}</View>
      )}
    </View>
  );
});

/** The website's 220 px orb, smaller when the space between the header and the card is short. */
function orbSize(room: number) {
  if (room < 96) return 0; // no room for it at all: the card says who's talking
  return Math.max(0, Math.min(220, Math.floor(room)));
}

function BurstHeart({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 650);
    return () => clearTimeout(t);
  }, [onDone]);
  return <SiteIcon name="heart" size={110} color={colors.accent} filled />;
}

const styles = StyleSheet.create({
  stage: { flex: 1, paddingHorizontal: 16, gap: 18, justifyContent: 'flex-end' },
  orbWrap: { flex: 1, minHeight: 0, alignItems: 'center', justifyContent: 'center' },
  narrating: { position: 'absolute', bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 6 },
  narratingText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 13 },
  burst: { position: 'absolute', alignSelf: 'center' },
  railWrap: { position: 'absolute', right: 12 },
  cardBesideRail: { marginRight: 66 },
});

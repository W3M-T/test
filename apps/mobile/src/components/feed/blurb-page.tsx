/**
 * One full-screen pod, laid out like poddn.com/listen: topic-tinted aurora behind, the voice orb
 * in the middle, the glass card at the bottom and the action rail on the right.
 * Swipe for the next voice. Double-tap anywhere off the card to like (an app extra).
 */
import { formatDuration, getTopic, timeAgo, topicColor, type BlurbCard, nameOf } from '@poddn/core';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import { Avatar } from '@/components/ui/avatar';
import { Aurora } from '@/components/ui/aurora';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { SiteIcon } from '@/components/ui/site-icons';
import { Waveform } from '@/components/ui/waveform';
import { useActions } from '@/hooks/use-actions';
import { useSafety } from '@/hooks/use-safety';
import { useCardView } from '@/lib/card-store';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useSession } from '@/providers/session';
import { accentGradient, colors, fonts } from '@/theme';
import { ActionRail, railButtons, railHeight, railSizeFor } from './action-rail';
import { LiveCaption } from './live-caption';
import { VoiceOrb } from './voice-orb';

export const STATUS_LABEL: Record<string, string> = {
  processing: 'Processing…',
  held: 'In review',
  failed: 'Couldn’t process',
  removed: 'Removed',
};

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
  const topic = getTopic(card.topic);
  const mine = card.viewer.is_author || (!!profile && card.author.id === profile.id);
  const anonymous = card.is_anonymous && !mine;
  const compact = height < 740;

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
          {burst > 0 && (
            <Animated.View key={burst} entering={ZoomIn.springify().damping(9)} exiting={FadeOut.duration(500)} style={styles.burst} pointerEvents="none">
              <BurstHeart onDone={() => setBurst(0)} />
            </Animated.View>
          )}
        </Pressable>

        <Glass style={[styles.card, railLayout === 'column' && styles.cardBesideRail]} intensity={45}>
          <View style={styles.authorRow}>
            <Pressable
              onPress={() => !anonymous && actions.openAuthor(card)}
              disabled={anonymous}
              style={styles.author}
              accessibilityRole={anonymous ? undefined : 'link'}
            >
              <Avatar author={card.author} size={40} anonymous={anonymous} />
              <View style={styles.who}>
                <View style={styles.nameRow}>
                  <Text style={styles.name} numberOfLines={1}>{nameOf(card.author, anonymous)}</Text>
                  {card.author.is_verified && <Icon name="verified" size={16} color={colors.verified} filled={false} />}
                </View>
                <Text style={styles.meta} numberOfLines={1}>
                  {anonymous ? 'Posted anonymously · ' : ''}{timeAgo(card.created_at)}
                </Text>
              </View>
            </Pressable>
            {!anonymous && !mine && (
              view.following ? (
                <Pressable onPress={() => actions.follow(card.author.id, card.viewer.following, false)} style={[styles.follow, styles.followOn]} accessibilityRole="button" accessibilityState={{ selected: true }}>
                  <Text style={[styles.followText, styles.followOnText]}>Following</Text>
                </Pressable>
              ) : (
                <Pressable onPress={() => actions.follow(card.author.id, card.viewer.following, true, card.id)} accessibilityRole="button" accessibilityState={{ selected: false }}>
                  <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={[styles.follow, styles.followGlow]}>
                    <Text style={styles.followText}>Follow</Text>
                  </LinearGradient>
                </Pressable>
              )
            )}
          </View>

          <View style={styles.chips}>
            {topic && (
              <View style={styles.pill}>
                <View style={[styles.dot, { backgroundColor: topicColor(card.topic) }]} />
                <Text style={styles.pillText}>{topic.name}</Text>
              </View>
            )}
            <View style={styles.pill}>
              <Text style={styles.pillText}>{formatDuration(card.duration_ms)}</Text>
            </View>
            {card.status !== 'ready' && (
              <View style={[styles.pill, { borderColor: colors.warning }]}>
                <Text style={[styles.pillText, { color: colors.warning }]}>{STATUS_LABEL[card.status] ?? card.status}</Text>
              </View>
            )}
            {card.parent && (
              <Pressable
                onPress={() => !card.parent!.unavailable && actions.openThread(card.parent!.id)}
                style={styles.replying}
                accessibilityRole="link"
              >
                <SiteIcon name="reply" size={14} color={colors.textSecondary} />
                <Text style={styles.replyingText} numberOfLines={1}>
                  {card.parent.unavailable || !card.parent.author_handle
                    ? (card.is_duet ? 'Duet with a removed pod' : 'Replying to a removed pod')
                    : <>{card.is_duet ? 'Duet with' : 'Replying to'} <Text style={styles.replyingHandle}>@{card.parent.author_handle}</Text></>}
                </Text>
              </Pressable>
            )}
          </View>

          {!!card.title && (
            <Text style={styles.quote} numberOfLines={compact ? 2 : 3}>“{card.title}”</Text>
          )}

          <LiveCaption segments={card.transcript_segments} positionMs={positionMs} started={positionMs > 0 || playing} fallback={card.transcript ?? card.caption} />

          <View style={styles.playRow}>
            <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'} style={({ pressed }) => pressed && { transform: [{ scale: 0.95 }] }}>
              <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={styles.playBtn}>
                <SiteIcon name={playing ? 'pause' : 'play'} size={22} color={colors.onAccent} />
              </LinearGradient>
            </Pressable>
            <View style={styles.waveWrap}>
              <Waveform
                peaks={card.waveform}
                progress={progress}
                height={compact ? 38 : 46}
                bars={40}
                dimColor="rgba(255,255,255,0.26)"
                onSeek={active ? (f) => controls.seek(f * durationMs) : undefined}
              />
              <View style={styles.timing}>
                <Text style={styles.time}>{formatDuration(positionMs)}</Text>
                <Text style={styles.time}>{formatDuration(durationMs)}</Text>
              </View>
            </View>
          </View>
          {railLayout === 'row' && rail('row')}
        </Glass>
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
  card: { borderRadius: 28, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 18, gap: 14 },
  cardBesideRail: { marginRight: 66 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  author: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  who: { flex: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 15, lineHeight: 18, flexShrink: 1 },
  meta: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 17 },
  follow: { height: 30, paddingHorizontal: 12, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  followGlow: { shadowColor: '#0094F2', shadowOpacity: 0.35, shadowRadius: 9, shadowOffset: { width: 0, height: 6 }, elevation: 4 },
  followOn: { backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: colors.glassBorder },
  followText: { color: colors.onAccent, fontFamily: fonts.bold, fontSize: 12.5 },
  followOnText: { color: colors.textSecondary },
  chips: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 28, paddingHorizontal: 12, borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  pillText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12.5 },
  replying: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  replyingText: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13, flexShrink: 1 },
  replyingHandle: { color: colors.text, fontFamily: fonts.bold },
  quote: { color: colors.text, fontFamily: fonts.extrabold, fontSize: 21, lineHeight: 26, letterSpacing: -0.42 },
  playRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  playBtn: {
    width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#0094F2', shadowOpacity: 0.4, shadowRadius: 13, shadowOffset: { width: 0, height: 10 }, elevation: 6,
  },
  waveWrap: { flex: 1, minWidth: 0, gap: 4 },
  timing: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12.5, fontVariant: ['tabular-nums'] },
});

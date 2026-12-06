/**
 * One full-screen blurb: the "glass overview" of the page. Topic-tinted aurora behind,
 * the speaker's voice orb in the middle, and a frosted glass card with who's talking,
 * the quote, live captions and a scrubbable waveform. Swipe for the next voice.
 */
import { formatDuration, getTopic, KINDS, timeAgo, type BlurbCard, nameOf } from '@poddn/core';
import { memo, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, ZoomIn, ZoomOut } from 'react-native-reanimated';
import { Avatar } from '@/components/ui/avatar';
import { Aurora } from '@/components/ui/aurora';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon } from '@/components/ui/icon';
import { Waveform } from '@/components/ui/waveform';
import { useActions } from '@/hooks/use-actions';
import { useSafety } from '@/hooks/use-safety';
import { useCardView } from '@/lib/card-store';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useSession } from '@/providers/session';
import { colors, fonts, type } from '@/theme';
import { ActionRail, railHeight } from './action-rail';
import { LiveCaption } from './live-caption';
import { VoiceOrb } from './voice-orb';

export const STATUS_LABEL: Record<string, string> = {
  processing: 'Processing…',
  held: 'In review',
  failed: 'Couldn’t process',
  removed: 'Removed',
};

export const BlurbPage = memo(function BlurbPage({
  card, height, active, topInset, bottomInset,
}: {
  card: BlurbCard;
  height: number;
  active: boolean;
  topInset: number;
  bottomInset: number;
}) {
  const view = useCardView(card);
  const actions = useActions();
  const safety = useSafety();
  const controls = usePlayerControls();
  const player = usePlayer();
  const { profile } = useSession();
  const [burst, setBurst] = useState(0);
  const [cardH, setCardH] = useState(300);
  const lastTap = useRef(0);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const positionMs = active ? player.positionMs : 0;
  const durationMs = active && player.durationMs > 0 ? player.durationMs : card.duration_ms;
  const progress = durationMs > 0 ? positionMs / durationMs : 0;
  const playing = active && player.playing;
  const peakIndex = Math.min(card.waveform.length - 1, Math.floor(progress * card.waveform.length));
  const level = card.waveform[Math.max(0, peakIndex)] ?? 0.3;
  const topic = getTopic(card.topic);
  const isSelf = card.viewer.is_author || (!!profile && card.author.id === profile.id);
  const compact = height < 720;

  // The rail sits between the header and the card; size it to the room it has, and fold it
  // into the card as a row on short screens.
  const railSpace = height - bottomInset - cardH - 14 - (topInset + 64);
  const railSize = Math.max(40, Math.min(52, Math.floor((railSpace - 30) / 4) - 18));
  const railLayout = railSpace >= railHeight(40) ? 'column' : 'row';
  const rail = (layout: 'column' | 'row') => (
    <ActionRail
      card={view}
      size={railSize}
      layout={layout}
      onLike={() => actions.like(card)}
      onReply={() => actions.reply(card)}
      onComments={() => actions.openComments(card)}
      onShare={() => actions.share(card)}
      onSave={() => actions.save(card)}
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

  return (
    <View style={{ height }}>
      <Aurora topic={card.topic} active={active} />

      <Pressable
        style={[styles.stage, { paddingTop: topInset + 56 }]}
        onPress={onSurfacePress}
        accessibilityRole="button"
        accessibilityLabel={playing ? 'Pause' : 'Play'}
        accessibilityHint="Double tap quickly to like"
      >
        <VoiceOrb author={card.author} topic={card.topic} level={level} playing={playing} size={compact ? 104 : 128} />
        {active && !playing && !player.narrating && (
          <Animated.View entering={ZoomIn.duration(160)} exiting={ZoomOut.duration(120)} style={styles.playOverlay} pointerEvents="none">
            <Glass style={styles.playButton} intensity={50}>
              <Icon name="play" size={30} filled />
            </Glass>
          </Animated.View>
        )}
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

      {railLayout === 'column' && (
        <View style={[styles.railWrap, { bottom: bottomInset + cardH + 14 }]}>{rail('column')}</View>
      )}

      <View style={[styles.cardWrap, { paddingBottom: bottomInset }]} onLayout={(e) => setCardH(e.nativeEvent.layout.height - bottomInset)}>
        {card.parent && (
          <Pressable onPress={() => !card.parent!.unavailable && actions.openThread(card.parent!.id)} style={styles.parentChip}>
            <Glass style={styles.parentInner} intensity={30}>
              <Icon name="reply" size={14} color={colors.textSecondary} />
              <Text style={styles.parentText} numberOfLines={1}>
                {card.parent.unavailable
                  ? `${card.is_duet ? 'Duet with' : 'Replying to'} a pod that’s no longer available`
                  : `${card.is_duet ? 'Duet with' : 'Replying to'} @${card.parent.author_handle}${card.parent.title ? ` · ${card.parent.title}` : ''}`}
              </Text>
            </Glass>
          </Pressable>
        )}
        <Glass style={styles.card} intensity={45}>
          <View style={styles.authorRow}>
            <Pressable onPress={() => actions.openAuthor(card)} style={styles.authorLeft} accessibilityRole="link">
              <Avatar author={card.author} size={40} />
              <View style={{ flexShrink: 1 }}>
                <View style={styles.nameRow}>
                  <Text style={styles.name} numberOfLines={1}>{nameOf(card.author, card.is_anonymous)}</Text>
                  {card.author.is_verified && <Icon name="verified" size={16} color={colors.verified} filled={false} />}
                </View>
                <Text style={styles.meta} numberOfLines={1}>
                  {card.is_anonymous ? 'Posted anonymously · ' : ''}{timeAgo(card.created_at)}
                </Text>
              </View>
            </Pressable>
            {!isSelf && !card.is_anonymous && (
              view.following ? (
                <Pressable onPress={() => actions.follow(card.author.id, card.viewer.following, false)} style={styles.followingPill}>
                  <Text style={styles.followingText}>Following</Text>
                </Pressable>
              ) : (
                <GradientButton size="sm" title="Follow" onPress={() => actions.follow(card.author.id, card.viewer.following, true, card.id)} />
              )
            )}
          </View>

          <View style={styles.chips}>
            {topic && (
              <View style={styles.chip}>
                <View style={[styles.dot, { backgroundColor: `hsl(${topic.hue}, 90%, 66%)` }]} />
                <Text style={styles.chipText}>{topic.name}</Text>
              </View>
            )}
            <View style={styles.chip}>
              <Text style={styles.chipText}>{KINDS[card.kind].label}</Text>
            </View>
            {card.status !== 'ready' && (
              <View style={[styles.chip, { borderColor: colors.warning }]}>
                <Text style={[styles.chipText, { color: colors.warning }]}>{STATUS_LABEL[card.status] ?? card.status}</Text>
              </View>
            )}
            <Pressable onPress={() => safety.blurbMenu(card)} style={styles.moreBtn} hitSlop={10} accessibilityRole="button" accessibilityLabel="More options">
              <Icon name="more" size={18} color={colors.textSecondary} />
            </Pressable>
          </View>

          {!!card.title && (
            <Text style={[type.quote, compact && { fontSize: 18, lineHeight: 24 }]} numberOfLines={compact ? 2 : 3}>
              “{card.title}”
            </Text>
          )}

          <LiveCaption segments={card.transcript_segments} positionMs={positionMs} active={active} fallback={card.caption} />

          <Waveform
            peaks={card.waveform}
            progress={progress}
            height={compact ? 30 : 36}
            bars={52}
            onSeek={active ? (f) => controls.seek(f * durationMs) : undefined}
          />
          <View style={styles.timeRow}>
            <Text style={styles.time}>{formatDuration(positionMs)}</Text>
            <Pressable onPress={() => actions.openThread(card)} hitSlop={8}>
              <Text style={styles.threadLink}>
                {card.reply_count > 0 ? `${card.reply_count} voice repl${card.reply_count === 1 ? 'y' : 'ies'} ›` : 'Open conversation ›'}
              </Text>
            </Pressable>
            <Text style={styles.time}>{formatDuration(durationMs)}</Text>
          </View>
          {railLayout === 'row' && rail('row')}
        </Glass>
      </View>
    </View>
  );
});

function BurstHeart({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, 650);
    return () => clearTimeout(t);
  }, [onDone]);
  return <Icon name="heart" size={110} color={colors.accent} filled />;
}

const styles = StyleSheet.create({
  stage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'flex-start' },
  playOverlay: { position: 'absolute', top: '24%', alignSelf: 'center' },
  playButton: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', paddingLeft: 4 },
  narrating: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: -8 },
  narratingText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 13 },
  burst: { position: 'absolute', top: '22%', alignSelf: 'center' },
  railWrap: { position: 'absolute', right: 12 },
  cardWrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 12, gap: 8 },
  parentChip: { alignSelf: 'flex-start', maxWidth: '88%' },
  parentInner: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  parentText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12, flexShrink: 1 },
  card: { borderRadius: 28, padding: 16, gap: 10 },
  authorRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  authorLeft: { flexDirection: 'row', alignItems: 'center', gap: 10, flexShrink: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 16, flexShrink: 1 },
  meta: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13 },
  followingPill: { paddingHorizontal: 14, height: 34, borderRadius: 17, borderWidth: 1, borderColor: colors.glassBorder, justifyContent: 'center' },
  followingText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
  chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' },
  moreBtn: { marginLeft: 'auto', paddingHorizontal: 6, paddingVertical: 2 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)',
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: -4 },
  time: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 12, fontVariant: ['tabular-nums'] },
  threadLink: { color: colors.accentSoft, fontFamily: fonts.bold, fontSize: 12 },
});

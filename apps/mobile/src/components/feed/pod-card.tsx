/**
 * The website's glass pod card: who's talking (and Follow), the topic and length, the quote,
 * captions and the play button with the waveform. Used on Listen and on the pod page.
 */
import { formatDuration, getTopic, timeAgo, topicColor, type BlurbCard, nameOf } from '@poddn/core';
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import { Avatar } from '@/components/ui/avatar';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { SiteIcon } from '@/components/ui/site-icons';
import { Waveform } from '@/components/ui/waveform';
import { useActions } from '@/hooks/use-actions';
import { useCardView } from '@/lib/card-store';
import { useSession } from '@/providers/session';
import { accentGradient, colors, fonts } from '@/theme';
import { LiveCaption } from './live-caption';

export const STATUS_LABEL: Record<string, string> = {
  processing: 'Processing…',
  held: 'In review',
  failed: 'Couldn’t process',
  removed: 'Removed',
};

export function PodCard({
  card, positionMs, durationMs, playing, compact = false, onToggle, onSeek, hold, style, children,
}: {
  card: BlurbCard;
  positionMs: number;
  durationMs: number;
  playing: boolean;
  compact?: boolean;
  onToggle: () => void;
  onSeek?: (fraction: number) => void;
  /** Hold-to-speed press handlers (useHoldToSpeed): holding the card anywhere but its buttons and waveform. */
  hold?: Pick<PressableProps, 'delayLongPress' | 'onLongPress' | 'onPressOut'>;
  style?: StyleProp<ViewStyle>;
  /** Under the play row (the folded action rail on short phones). */
  children?: ReactNode;
}) {
  const view = useCardView(card);
  const actions = useActions();
  const { profile } = useSession();
  const topic = getTopic(card.topic);
  const mine = card.viewer.is_author || (!!profile && card.author.id === profile.id);
  const anonymous = card.is_anonymous && !mine;
  const progress = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;

  const glass = (
    <Glass style={[styles.card, !hold && style]} intensity={45}>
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
        <Pressable onPress={onToggle} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'} style={({ pressed }) => pressed && { transform: [{ scale: 0.95 }] }}>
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
            onSeek={onSeek}
          />
          <View style={styles.timing}>
            <Text style={styles.time}>{formatDuration(positionMs)}</Text>
            <Text style={styles.time}>{formatDuration(durationMs)}</Text>
          </View>
        </View>
      </View>
      {children}
    </Glass>
  );
  return hold ? <Pressable style={style} accessible={false} {...hold}>{glass}</Pressable> : glass;
}

const styles = StyleSheet.create({
  card: { borderRadius: 28, paddingTop: 20, paddingHorizontal: 20, paddingBottom: 18, gap: 14 },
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

/**
 * Bottom left of a big-captions pod, as on poddn.com/listen: Follow and the sound button on one
 * line, then who's talking and the title, with the waveform under it as a thin scrubber. The topic
 * is a dot on its category at the top, and the length is at the end of the waveform.
 */
import { formatDuration, timeAgo, type BlurbCard, nameOf } from '@poddn/core';
import type { ReactNode } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { SiteIcon } from '@/components/ui/site-icons';
import { Waveform } from '@/components/ui/waveform';
import { useActions } from '@/hooks/use-actions';
import { useCardView } from '@/lib/card-store';
import { useSession } from '@/providers/session';
import { accentGradient, colors, fonts } from '@/theme';
import { STATUS_LABEL } from './pod-card';

export function PodInfo({ card, compact = false, sound }: { card: BlurbCard; compact?: boolean; sound?: ReactNode }) {
  const view = useCardView(card);
  const actions = useActions();
  const { profile } = useSession();
  const mine = card.viewer.is_author || (!!profile && card.author.id === profile.id);
  const anonymous = card.is_anonymous && !mine;
  const canFollow = !anonymous && !mine;
  return (
    <View style={styles.info}>
      {(canFollow || !!sound) && (
        <View style={styles.actions}>
          {canFollow && (
            view.following ? (
              <Pressable onPress={() => actions.follow(card.author.id, card.viewer.following, false)} style={[styles.follow, styles.followOn]} accessibilityRole="button" accessibilityState={{ selected: true }} accessibilityLabel={`Following ${nameOf(card.author, false)}`}>
                <Text style={[styles.followText, styles.followOnText]}>Following</Text>
              </Pressable>
            ) : (
              <Pressable onPress={() => actions.follow(card.author.id, card.viewer.following, true, card.id)} accessibilityRole="button" accessibilityState={{ selected: false }} accessibilityLabel={`Follow ${nameOf(card.author, false)}`}>
                <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={styles.follow}>
                  <Text style={styles.followText}>Follow</Text>
                </LinearGradient>
              </Pressable>
            )
          )}
          {sound}
        </View>
      )}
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
              {card.status !== 'ready' && <Text style={styles.status}> · {STATUS_LABEL[card.status] ?? card.status}</Text>}
            </Text>
          </View>
        </Pressable>
      </View>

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
      {!!card.title && <Text style={styles.title} numberOfLines={compact ? 1 : 2}>{card.title}</Text>}
    </View>
  );
}

/** The waveform as a thin scrubber: tap or drag to move through the pod, with or without sound. */
export function Scrubber({ card, positionMs, durationMs, onSeek }: {
  card: BlurbCard;
  positionMs: number;
  durationMs: number;
  onSeek?: (fraction: number) => void;
}) {
  const progress = durationMs > 0 ? Math.min(1, positionMs / durationMs) : 0;
  return (
    <View style={styles.scrub}>
      <Waveform peaks={card.waveform} progress={progress} height={24} bars={56} gap={2} dimColor="rgba(255,255,255,0.3)" onSeek={onSeek} />
      <View style={styles.timing}>
        <Text style={styles.time}>{formatDuration(positionMs)}</Text>
        <Text style={styles.time}>{formatDuration(durationMs)}</Text>
      </View>
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.5)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 8 } as const;

const styles = StyleSheet.create({
  info: { gap: 10 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  authorRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  author: { flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10 },
  who: { flexShrink: 1, minWidth: 0 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 15, lineHeight: 18, flexShrink: 1, ...shadow },
  meta: { color: 'rgba(255,255,255,0.62)', fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17 },
  follow: { height: 30, paddingHorizontal: 12, borderRadius: 999, alignItems: 'center', justifyContent: 'center' },
  followOn: { backgroundColor: 'rgba(255,255,255,0.12)', borderWidth: 1, borderColor: colors.glassBorder },
  followText: { color: colors.onAccent, fontFamily: fonts.bold, fontSize: 12.5 },
  followOnText: { color: colors.textSecondary },
  status: { color: colors.warning },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 15.5, lineHeight: 20, ...shadow },
  replying: { flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 },
  replyingText: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13, flexShrink: 1 },
  replyingHandle: { color: colors.text, fontFamily: fonts.bold },
  scrub: { gap: 4 },
  timing: { flexDirection: 'row', justifyContent: 'space-between' },
  time: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, fontVariant: ['tabular-nums'] },
});

import { formatCount, formatDuration, getTopic, timeAgo, type BlurbCard, type ListenSource, nameOf } from '@poddn/core';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar } from '@/components/ui/avatar';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { Waveform } from '@/components/ui/waveform';
import { STATUS_LABEL } from '@/components/feed/blurb-page';
import { useActions } from '@/hooks/use-actions';
import { useCardView } from '@/lib/card-store';
import { useToast } from '@/providers/toast';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { colors, fonts } from '@/theme';

/** A blurb in a list (profile, discover, search, thread). Plays in place. */
export const BlurbRow = memo(function BlurbRow({
  card, list, listKey, index, source = 'profile', showParent = true,
}: {
  card: BlurbCard;
  list: BlurbCard[];
  listKey: string;
  index: number;
  source?: ListenSource;
  showParent?: boolean;
}) {
  const view = useCardView(card);
  const player = usePlayer();
  const controls = usePlayerControls();
  const actions = useActions();
  const toast = useToast();
  const isCurrent = player.current?.id === card.id;
  const playing = isCurrent && player.playing;
  const progress = isCurrent && player.durationMs > 0 ? player.positionMs / player.durationMs : 0;
  const topic = getTopic(card.topic);

  const onPlay = () => {
    if (!card.audio_url) {
      toast(card.status === 'held' ? 'This pod is in review — it’ll play once it’s approved.' : 'This pod isn’t available.');
      return;
    }
    if (isCurrent) return controls.toggle();
    const inQueue = player.queueKey === listKey ? player.queue.findIndex((b) => b.id === card.id) : -1;
    if (inQueue >= 0) controls.skipTo(inQueue);
    else controls.setQueue(listKey, list, index, { source });
  };

  return (
    <Pressable onPress={() => actions.openThread(card)} accessibilityRole="button" accessibilityLabel={`${nameOf(card.author, card.is_anonymous)}: ${card.title ?? ''}`}>
      <Glass style={[styles.row, isCurrent && styles.current]} intensity={25}>
        <View style={styles.top}>
          <Avatar author={card.author} size={36} />
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {nameOf(card.author, card.is_anonymous)}
              {card.author.is_verified ? ' ✓' : ''}
              <Text style={styles.meta}>  · {timeAgo(card.created_at)}{topic ? ` · ${topic.name}` : ''}</Text>
            </Text>
            {showParent && card.parent && (
              <Text style={styles.parent} numberOfLines={1}>
                ↳ {card.is_duet ? 'duet with' : 'replying to'} {card.parent.unavailable ? 'a removed pod' : `@${card.parent.author_handle}`}
              </Text>
            )}
          </View>
          {card.status !== 'ready' && <Text style={styles.status}>{STATUS_LABEL[card.status] ?? card.status}</Text>}
        </View>
        {!!card.title && <Text style={styles.title} numberOfLines={2}>{card.title}</Text>}
        <View style={styles.playerRow}>
          <Pressable onPress={onPlay} style={styles.play} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'} hitSlop={6}>
            <Icon name={playing ? 'pause' : 'play'} size={18} color={colors.onAccent} filled />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Waveform peaks={card.waveform} progress={progress} height={26} bars={40} gap={2} />
          </View>
          <Text style={styles.duration}>{formatDuration(isCurrent ? player.durationMs - player.positionMs : card.duration_ms)}</Text>
        </View>
        <View style={styles.stats}>
          <Pressable onPress={() => actions.like(card)} style={styles.stat} hitSlop={6}>
            <Icon name="heart" size={15} color={view.liked ? colors.accent : colors.textTertiary} filled={view.liked} />
            <Text style={styles.statText}>{formatCount(view.like_count)}</Text>
          </Pressable>
          <Pressable onPress={() => actions.reply(card)} style={styles.stat} hitSlop={6}>
            <Icon name="mic" size={15} color={colors.textTertiary} />
            <Text style={styles.statText}>{formatCount(view.reply_count)}</Text>
          </Pressable>
          <Pressable onPress={() => actions.openComments(card)} style={styles.stat} hitSlop={6}>
            <Icon name="comment" size={15} color={colors.textTertiary} />
            <Text style={styles.statText}>{formatCount(view.comment_count)}</Text>
          </Pressable>
          <View style={styles.stat}>
            <Icon name="headphones" size={15} color={colors.textTertiary} />
            <Text style={styles.statText}>{formatCount(view.listen_count)}</Text>
          </View>
        </View>
      </Glass>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: { borderRadius: 22, padding: 14, gap: 10 },
  current: { borderColor: 'rgba(8,190,245,0.55)' },
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  meta: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13 },
  parent: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, marginTop: 1 },
  status: { color: colors.warning, fontFamily: fonts.bold, fontSize: 12 },
  title: { color: colors.text, fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  playerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  play: { width: 36, height: 36, borderRadius: 18, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', paddingLeft: 2 },
  duration: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 12, fontVariant: ['tabular-nums'], minWidth: 34, textAlign: 'right' },
  stats: { flexDirection: 'row', gap: 18 },
  stat: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  statText: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 12 },
});

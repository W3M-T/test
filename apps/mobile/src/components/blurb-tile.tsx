import { brandHue, formatDuration, getTopic, type BlurbCard } from '@poddn/core';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { usePlayer } from '@/providers/player';
import { colors, fonts } from '@/theme';

/** Square "voice tile" for profile grids — concentric rings like the reference design. */
export const BlurbTile = memo(function BlurbTile({ card, size, onPress }: { card: BlurbCard; size: number; onPress: () => void }) {
  const hue = getTopic(card.topic)?.hue ?? brandHue;
  const player = usePlayer();
  const isCurrent = player.current?.id === card.id && player.playing;
  return (
    <Pressable onPress={onPress} style={[styles.tile, { width: size, height: size * 1.18 }]} accessibilityRole="button" accessibilityLabel={card.title ?? 'Blurb'}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bgRaised }]} />
      {[1.25, 0.95, 0.68].map((f, i) => (
        <View
          key={i}
          style={[
            styles.ring,
            {
              width: size * f, height: size * f, borderRadius: (size * f) / 2,
              top: size * 0.62 - (size * f) / 2, left: size / 2 - (size * f) / 2,
              backgroundColor: `hsla(${hue}, 70%, ${18 + i * 4}%, ${0.45 + i * 0.15})`,
            },
          ]}
        />
      ))}
      <View style={styles.header}>
        <View style={[styles.dot, { backgroundColor: `hsl(${hue}, 90%, 66%)` }]} />
        <Text style={styles.topic} numberOfLines={1}>{getTopic(card.topic)?.name ?? 'Blurb'}</Text>
      </View>
      <View style={styles.center}>
        <Text style={styles.title} numberOfLines={4}>{card.title ?? 'Untitled thought'}</Text>
      </View>
      <View style={styles.footer}>
        <Icon name={isCurrent ? 'waves' : 'play'} size={12} color={colors.text} filled={!isCurrent} />
        <Text style={styles.duration}>{formatDuration(card.duration_ms)}</Text>
        {card.status !== 'ready' && <Text style={styles.processing}>{card.status === 'held' ? 'In review' : card.status === 'processing' ? 'Processing' : card.status === 'failed' ? 'Failed' : 'Removed'}</Text>}
        {card.is_anonymous && <Icon name="incognito" size={12} color={colors.textSecondary} />}
      </View>
    </Pressable>
  );
});

const styles = StyleSheet.create({
  tile: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  ring: { position: 'absolute' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 6, padding: 10 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  topic: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 11, letterSpacing: 0.3, textTransform: 'uppercase' },
  center: { flex: 1, justifyContent: 'center', paddingHorizontal: 14 },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 14, lineHeight: 19, textAlign: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 5, padding: 10 },
  duration: { color: colors.text, fontFamily: fonts.bold, fontSize: 11 },
  processing: { color: colors.warning, fontFamily: fonts.bold, fontSize: 11 },
});

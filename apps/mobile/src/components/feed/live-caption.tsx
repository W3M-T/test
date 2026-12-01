import { activeSegmentIndex, type TranscriptSegment } from '@poddn/core';
import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { colors, fonts } from '@/theme';

/** One line of live captions, synced to playback. Readable on a glance, like a HUD. */
export const LiveCaption = memo(function LiveCaption({
  segments, positionMs, active, fallback,
}: {
  segments: readonly TranscriptSegment[];
  positionMs: number;
  active: boolean;
  fallback: string | null;
}) {
  const i = active ? activeSegmentIndex(segments, positionMs) : -1;
  const text = i >= 0 ? segments[i]!.text : fallback ?? segments[0]?.text ?? '';
  if (!text) return null;
  return (
    <View style={styles.row} accessibilityLiveRegion="polite">
      <View style={styles.cc}>
        <Icon name="captions" size={14} color={colors.textSecondary} />
      </View>
      <Text style={[styles.text, !active && styles.dim]} numberOfLines={2}>
        {text}
      </Text>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', minHeight: 40 },
  cc: { paddingTop: 2 },
  text: { flex: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 15, lineHeight: 20 },
  dim: { color: colors.textSecondary },
});

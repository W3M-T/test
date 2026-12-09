import { activeSegmentIndex, type TranscriptSegment } from '@poddn/core';
import { memo } from 'react';
import { StyleSheet, Text } from 'react-native';
import { colors, fonts } from '@/theme';

/**
 * Captions synced to playback, as on the website: the line before (dimmed) and the line being
 * said now (white). Before it plays, the first line in grey. Not a live region: a caption that
 * changes every few seconds would talk over the pod for screen-reader users.
 */
export const LiveCaption = memo(function LiveCaption({
  segments, positionMs, started, fallback, lines = 2,
}: {
  segments: readonly TranscriptSegment[];
  positionMs: number;
  started: boolean;
  fallback: string | null;
  lines?: number;
}) {
  const i = started ? activeSegmentIndex(segments, positionMs) : -1;
  if (i < 0) {
    const preview = segments[0]?.text ?? fallback ?? '';
    return <Text style={[styles.caption, styles.idle, { minHeight: lines * 22 }]} numberOfLines={lines}>{preview}</Text>;
  }
  const now = segments[i]!.text;
  // The line being said must stay whole, so the one before goes when both won't fit.
  const before = segments[i - 1]?.text;
  const prev = before && before.length + now.length <= lines * 48 ? before : null;
  return (
    <Text style={[styles.caption, { minHeight: lines * 22 }]} numberOfLines={lines + 1}>
      {prev ? `${prev} ` : ''}
      <Text style={styles.now}>{now}</Text>
    </Text>
  );
});

const styles = StyleSheet.create({
  caption: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
  idle: { color: colors.textTertiary },
  now: { color: colors.text },
});

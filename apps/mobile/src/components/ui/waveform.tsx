import { resamplePeaks } from '@poddn/core';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { accentGradient } from '@/theme';

/**
 * Bar waveform with a played portion in the accent gradient. Tap/drag to seek.
 * Bars are plain Views (no SVG) so it renders identically on native and web.
 */
export const Waveform = memo(function Waveform({
  peaks, progress, height = 44, bars = 48, onSeek, dimColor = 'rgba(255,255,255,0.28)', gap = 3,
}: {
  peaks: readonly number[];
  progress: number; // 0..1
  height?: number;
  bars?: number;
  onSeek?: (fraction: number) => void;
  dimColor?: string;
  gap?: number;
}) {
  const [width, setWidth] = useState(0);
  const data = useMemo(() => resamplePeaks(peaks, bars), [peaks, bars]);
  const barWidth = width > 0 ? Math.max(1.5, (width - gap * (bars - 1)) / bars) : 2;
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const playedBars = Math.round(Math.max(0, Math.min(1, progress)) * bars);

  const seekFrom = (x: number) => {
    if (!onSeek || width <= 0) return;
    onSeek(Math.max(0, Math.min(1, x / width)));
  };

  return (
    <Pressable
      onLayout={onLayout}
      onPress={(e) => seekFrom(e.nativeEvent.locationX)}
      disabled={!onSeek}
      accessibilityRole="adjustable"
      accessibilityLabel="Playback position"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
      style={[styles.row, { height, gap }]}
    >
      {data.map((p, i) => {
        const h = Math.max(3, p * height);
        const played = i < playedBars;
        return played ? (
          <LinearGradient
            key={i}
            colors={accentGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={{ width: barWidth, height: h, borderRadius: barWidth / 2 }}
          />
        ) : (
          <View key={i} style={{ width: barWidth, height: h, borderRadius: barWidth / 2, backgroundColor: dimColor }} />
        );
      })}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
});

import { resamplePeaks } from '@poddn/core';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { accentGradient } from '@/theme';

/**
 * Bar waveform with a played portion in the accent gradient. Bars are plain Views (no SVG) so it
 * renders identically on native and web.
 *
 * With `onSeek` it's the only way to move time: tap to jump, or drag sideways to scrub. The drag
 * starts on sideways movement, so a vertical swipe that starts on it still turns the page. It
 * takes the touch, so holding on it scrubs instead of speeding the pod up.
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
  /** While scrubbing, bars follow the finger rather than the player (which catches up after). */
  const [dragging, setDragging] = useState<number | null>(null);
  const data = useMemo(() => resamplePeaks(peaks, bars), [peaks, bars]);
  const barWidth = width > 0 ? Math.max(1.5, (width - gap * (bars - 1)) / bars) : 2;
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const shown = dragging ?? progress;
  const playedBars = Math.round(Math.max(0, Math.min(1, shown)) * bars);

  const seekRef = useRef(onSeek);
  seekRef.current = onSeek;
  const widthRef = useRef(width);
  widthRef.current = width;
  const fractionAt = (x: number) => (widthRef.current > 0 ? Math.max(0, Math.min(1, x / widthRef.current)) : 0);

  const gesture = useMemo(() => {
    const tap = Gesture.Tap()
      .runOnJS(true)
      .onEnd((e, ok) => {
        if (ok) seekRef.current?.(fractionAt(e.x));
      });
    const pan = Gesture.Pan()
      .runOnJS(true)
      .activeOffsetX([-6, 6])
      .failOffsetY([-14, 14])
      .onStart((e) => setDragging(fractionAt(e.x)))
      .onUpdate((e) => setDragging(fractionAt(e.x)))
      .onEnd((e) => seekRef.current?.(fractionAt(e.x)))
      .onFinalize(() => setDragging(null));
    return Gesture.Exclusive(pan, tap);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const step = (d: number) => onSeek?.(Math.max(0, Math.min(1, progress + d)));

  const row = (
    <View
      onLayout={onLayout}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Playback position"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(progress * 100) }}
      accessibilityActions={onSeek ? [{ name: 'increment' }, { name: 'decrement' }] : undefined}
      onAccessibilityAction={onSeek ? (e) => step(e.nativeEvent.actionName === 'increment' ? 0.05 : -0.05) : undefined}
      // Claim the touch from the card behind, so a finger resting here never starts its
      // hold-to-speed; the feed can still take it for a vertical swipe.
      onStartShouldSetResponder={onSeek ? () => true : undefined}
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
    </View>
  );

  return onSeek ? <GestureDetector gesture={gesture}>{row}</GestureDetector> : row;
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', alignSelf: 'stretch' },
});

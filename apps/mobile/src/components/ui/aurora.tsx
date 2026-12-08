import { brandHue, getTopic } from '@poddn/core';
import { memo, useEffect, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '@/theme';

function Glow({ id, color, opacity, size }: { id: string; color: string; opacity: number; size: number }) {
  return (
    <Svg width={size} height={size}>
      <Defs>
        <RadialGradient id={id} cx="50%" cy="50%" r="50%">
          <Stop offset="0" stopColor={color} stopOpacity={opacity} />
          <Stop offset="0.55" stopColor={color} stopOpacity={opacity * 0.35} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width={size} height={size} fill={`url(#${id})`} />
    </Svg>
  );
}

/** Slowly drifting, topic-tinted light behind each pod, toned like the website's aurora. */
export const Aurora = memo(function Aurora({ topic, active = true, hue: hueOverride }: { topic: string | null; active?: boolean; hue?: number }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const hue = hueOverride ?? getTopic(topic)?.hue ?? brandHue;
  const t = useSharedValue(0);
  useEffect(() => {
    if (active) t.value = withRepeat(withTiming(1, { duration: 9000, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [active, t]);
  const blobA = useAnimatedStyle(() => ({
    transform: [{ translateX: -40 + t.value * 80 }, { translateY: -30 + t.value * 50 }, { scale: 1 + t.value * 0.15 }],
  }));
  const blobB = useAnimatedStyle(() => ({
    transform: [{ translateX: 30 - t.value * 70 }, { translateY: 40 - t.value * 60 }, { scale: 1.1 - t.value * 0.12 }],
  }));
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]} />
      <Animated.View style={[styles.blob, { top: -260, left: -240 }, blobA]}>
        <Glow id={`a${uid}`} color={`hsl(${hue}, 90%, 60%)`} opacity={0.22} size={680} />
      </Animated.View>
      <Animated.View style={[styles.blob, { top: 120, right: -300 }, blobB]}>
        <Glow id={`b${uid}`} color={`hsl(${(hue + 50) % 360}, 85%, 55%)`} opacity={0.15} size={620} />
      </Animated.View>
      <View style={[styles.blob, { bottom: -260, left: -200 }]}>
        <Glow id={`c${uid}`} color={`hsl(${(hue + 320) % 360}, 90%, 62%)`} opacity={0.1} size={560} />
      </View>
      <Svg style={StyleSheet.absoluteFill} width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={`v${uid}`} x1="0" y1="0" x2="0" y2="1">
            {/* The website's veil: a little darker at the top, clear in the middle, dark at the bottom. */}
            <Stop offset="0" stopColor={colors.bg} stopOpacity={0.35} />
            <Stop offset="0.4" stopColor={colors.bg} stopOpacity={0.15} />
            <Stop offset="1" stopColor={colors.bg} stopOpacity={0.88} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#v${uid})`} />
      </Svg>
    </View>
  );
});

const styles = StyleSheet.create({
  blob: { position: 'absolute' },
});

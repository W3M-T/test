import { topicColor, type AuthorSummary } from '@poddn/core';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing, type SharedValue, useAnimatedStyle, useSharedValue, withRepeat, withSequence, withTiming,
} from 'react-native-reanimated';
import { Avatar } from '@/components/ui/avatar';
import { accentGradient } from '@/theme';

/**
 * The speaker, visualized: avatar inside concentric rings that breathe with the
 * loudness envelope of what's being said right now.
 */
export const VoiceOrb = memo(function VoiceOrb({
  author, topic, level, playing, size = 132,
}: {
  author: Pick<AuthorSummary, 'handle' | 'display_name' | 'avatar_url'>;
  topic: string | null;
  level: number; // 0..1
  playing: boolean;
  size?: number;
}) {
  const amp = useSharedValue(0);
  const breathe = useSharedValue(0);

  useEffect(() => {
    amp.value = withTiming(playing ? level : 0, { duration: 180, easing: Easing.out(Easing.quad) });
  }, [level, playing, amp]);

  useEffect(() => {
    breathe.value = playing
      ? withRepeat(withSequence(withTiming(1, { duration: 1400 }), withTiming(0, { duration: 1400 })), -1)
      : withTiming(0, { duration: 400 });
  }, [playing, breathe]);

  const r0 = useRingStyle(0, amp, breathe);
  const r1 = useRingStyle(1, amp, breathe);
  const r2 = useRingStyle(2, amp, breathe);
  const color = topicColor(topic);

  return (
    <View style={[styles.wrap, { width: size * 2.2, height: size * 2.2 }]} pointerEvents="none">
      {[r2, r1, r0].map((style, i) => (
        <Animated.View
          key={i}
          style={[
            styles.ring,
            { width: size, height: size, borderRadius: size / 2, borderColor: i === 2 ? 'rgba(255,255,255,0.35)' : color },
            style,
          ]}
        />
      ))}
      <LinearGradient colors={accentGradient} style={[styles.halo, { width: size + 10, height: size + 10, borderRadius: (size + 10) / 2 }]}>
        <Avatar author={author} size={size} />
      </LinearGradient>
    </View>
  );
});

function useRingStyle(i: number, amp: SharedValue<number>, breathe: SharedValue<number>) {
  return useAnimatedStyle(() => ({
    opacity: 0.5 - i * 0.12 + amp.value * 0.25,
    transform: [{ scale: 1 + (i + 1) * 0.16 + amp.value * (0.12 + i * 0.1) + breathe.value * 0.03 * (i + 1) }],
  }));
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: 1.5, backgroundColor: 'rgba(255,255,255,0.025)' },
  halo: { alignItems: 'center', justifyContent: 'center' },
});

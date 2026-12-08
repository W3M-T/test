import { accentGradient, brandHue, getTopic, initials, LOGO, type AuthorSummary } from '@poddn/core';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useEffect, useId } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { Easing, type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { fonts } from '@/theme';
import Svg, { Defs, G, LinearGradient as SvgGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';

/**
 * The speaker, visualized like the website's voice orb: three rings that swell with the
 * loudness of what's being said right now, around a gradient core with their initials.
 */
export const VoiceOrb = memo(function VoiceOrb({
  author, topic, level, playing, anonymous = false, size = 220,
}: {
  author: Pick<AuthorSummary, 'handle' | 'display_name' | 'avatar_url'>;
  topic: string | null;
  level: number; // 0..1
  playing: boolean;
  anonymous?: boolean;
  size?: number;
}) {
  const amp = useSharedValue(0);
  useEffect(() => {
    amp.value = withTiming(playing ? Math.max(0, Math.min(1, level)) : 0, { duration: 120, easing: Easing.linear });
  }, [level, playing, amp]);

  const hue = getTopic(topic)?.hue ?? brandHue;
  const core = size * 0.42;
  const r0 = useRing(amp, 0.16);
  const r1 = useRing(amp, 0.11);
  const r2 = useRing(amp, 0.07);
  const glow = useAnimatedStyle(() => ({ opacity: 0.45 + amp.value * 0.55, transform: [{ scale: 1 + amp.value * 0.35 }] }));
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  const photo = !anonymous && author.avatar_url ? author.avatar_url : null;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
      <Animated.View style={[styles.ring, styles.ring0, { borderRadius: size / 2 }, r0]} />
      <Animated.View style={[styles.ring, { ...inset(size * 0.13), borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.04)' }, r1]} />
      <Animated.View style={[styles.ring, { ...inset(size * 0.26), borderRadius: size / 2, backgroundColor: 'rgba(255,255,255,0.05)' }, r2]} />
      {/* The core's blue glow (box-shadow on the website), brighter and wider as the voice gets louder. */}
      <Animated.View style={[{ position: 'absolute', width: core * 1.9, height: core * 1.9 }, glow]}>
        <Svg width="100%" height="100%">
          <Defs>
            <RadialGradient id={`g${uid}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0.5" stopColor="#0094F2" stopOpacity={0.45} />
              <Stop offset="1" stopColor="#0094F2" stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Rect width="100%" height="100%" fill={`url(#g${uid})`} />
        </Svg>
      </Animated.View>
      <View style={[styles.core, { width: core, height: core, borderRadius: core / 2 }]}>
        <LinearGradient
          colors={anonymous ? ['#3a3a40', '#1a1a1e'] : [`hsl(${hue}, 88%, 64%)`, accentGradient[1]]}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={StyleSheet.absoluteFill}
        />
        {anonymous ? (
          <Mark height={core * 0.42} />
        ) : (
          <Text style={[styles.initials, { fontSize: size * 0.12 }]} allowFontScaling={false}>{initials(author.handle)}</Text>
        )}
        {photo && <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" />}
        <View style={[StyleSheet.absoluteFill, styles.coreEdge, { borderRadius: core / 2 }]} />
      </View>
    </View>
  );
});

const inset = (n: number) => ({ top: n, left: n, right: n, bottom: n });

function useRing(amp: SharedValue<number>, k: number) {
  return useAnimatedStyle(() => ({ transform: [{ scale: 1 + amp.value * k }] }));
}

/** The Poddn mark, shown in place of initials for anonymous voices (as on the website). */
function Mark({ height }: { height: number }) {
  const g = LOGO.gradient;
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '');
  return (
    <Svg width={(height * LOGO.width) / LOGO.height} height={height} viewBox={`0 0 ${LOGO.width} ${LOGO.height}`}>
      <Defs>
        <SvgGradient id={`m${uid}`} gradientUnits="userSpaceOnUse" x1="0" y1={g.y1} x2="0" y2={g.y2}>
          <Stop offset="0" stopColor={g.from} />
          <Stop offset="1" stopColor={g.to} />
        </SvgGradient>
      </Defs>
      <Path fill="#fff" d={LOGO.letter} />
      <G fill={`url(#m${uid})`}>
        {LOGO.bars.map((b) => <Rect key={b.x} x={b.x} y={b.y} width={b.w} height={b.h} rx={b.w / 2} />)}
      </G>
    </Svg>
  );
}

const styles = StyleSheet.create({
  ring: { position: 'absolute', borderWidth: 1, borderColor: 'rgba(255,255,255,0.07)' },
  ring0: { top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(255,255,255,0.03)' },
  core: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#fff', fontFamily: fonts.extrabold, letterSpacing: -0.5 },
  coreEdge: { borderWidth: 2, borderColor: 'rgba(255,255,255,0.28)' },
});

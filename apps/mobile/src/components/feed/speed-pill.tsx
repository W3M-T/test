import { StyleSheet, Text } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Icon } from '@/components/ui/icon';
import { HOLD_RATE, usePlayer } from '@/providers/player';
import { colors, fonts } from '@/theme';

/** "▶▶ 2×" at the top of the pod while a finger holds it (useHoldToSpeed). */
export function SpeedPill({ visible }: { visible: boolean }) {
  const { rate } = usePlayer();
  if (!visible) return null;
  return (
    <Animated.View entering={FadeIn.duration(120)} exiting={FadeOut.duration(160)} style={styles.pill} pointerEvents="none" accessibilityLiveRegion="polite">
      <Icon name="fast" size={14} color={colors.text} />
      <Text style={styles.text}>{Math.max(HOLD_RATE, rate)}×</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pill: {
    position: 'absolute', top: 8, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 6,
    height: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
  },
  text: { color: colors.text, fontFamily: fonts.bold, fontSize: 14, fontVariant: ['tabular-nums'] },
});

/**
 * The "glass" surface used everywhere. iOS 26+ gets real Liquid Glass; iOS < 26 and web
 * get a backdrop blur; Android gets a translucent fill (blur on Android is costly).
 */
import { BlurView } from 'expo-blur';
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors } from '@/theme';

const liquid = Platform.OS === 'ios' && isLiquidGlassAvailable();

export function Glass({
  children, style, intensity = 40, strong = false, interactive = false, tint,
}: {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  intensity?: number;
  strong?: boolean;
  interactive?: boolean;
  tint?: string;
}) {
  if (liquid) {
    return (
      <GlassView glassEffectStyle="regular" colorScheme="dark" isInteractive={interactive} tintColor={tint} style={[styles.base, style]}>
        {children}
      </GlassView>
    );
  }
  return (
    <View style={[styles.base, styles.border, style]}>
      {Platform.OS !== 'android' && <BlurView intensity={intensity} tint="dark" style={[StyleSheet.absoluteFill, styles.under]} />}
      <View
        pointerEvents="none"
        style={[StyleSheet.absoluteFill, styles.under, { backgroundColor: tint ?? (strong || Platform.OS === 'android' ? 'rgba(30,18,66,0.72)' : colors.glass) }]}
      />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  // zIndex 0 makes the surface its own stacking context, so the blur/tint layers (zIndex -1)
  // always paint beneath children — including non-positioned ones like <svg> and <input> on web.
  base: { overflow: 'hidden', zIndex: 0 },
  under: { zIndex: -1 },
  border: { borderWidth: StyleSheet.hairlineWidth * 2, borderColor: colors.glassBorder },
});

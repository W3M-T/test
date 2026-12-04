import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { accentGradient, colors, fonts } from '@/theme';

export function GradientButton({
  title, onPress, icon, loading, disabled, style, size = 'md', variant = 'primary', accessibilityLabel,
}: {
  title: string;
  onPress?: () => void;
  icon?: ReactNode;
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  size?: 'sm' | 'md' | 'lg';
  variant?: 'primary' | 'secondary';
  accessibilityLabel?: string;
}) {
  const h = size === 'sm' ? 34 : size === 'lg' ? 56 : 46;
  const content = (
    <View style={[styles.inner, { height: h, paddingHorizontal: size === 'sm' ? 14 : 22 }]}>
      {loading ? <ActivityIndicator color={variant === 'primary' ? colors.onAccent : colors.text} /> : icon}
      <Text style={[styles.label, variant === 'primary' && { color: colors.onAccent }, size === 'sm' && { fontSize: 13 }, size === 'lg' && { fontSize: 17 }]}>{title}</Text>
    </View>
  );
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      style={({ pressed }) => [{ opacity: disabled ? 0.45 : pressed ? 0.85 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] }, style]}
    >
      {variant === 'primary' ? (
        <LinearGradient colors={accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[styles.pill, { borderRadius: h / 2 }]}>
          {content}
        </LinearGradient>
      ) : (
        <View style={[styles.pill, styles.secondary, { borderRadius: h / 2 }]}>{content}</View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { overflow: 'hidden' },
  secondary: { backgroundColor: colors.glassStrong, borderWidth: 1, borderColor: colors.glassBorder },
  inner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  label: { color: '#fff', fontFamily: fonts.bold, fontSize: 15 },
});

import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SiteIcon } from '@/components/ui/site-icons';
import { useActions } from '@/hooks/use-actions';
import { haptic } from '@/lib/feedback';
import { useSession } from '@/providers/session';
import { accentGradient, colors, fonts } from '@/theme';

/**
 * The website's phone bottom bar: Listen · Record (the big button) · You ("Log in" when signed
 * out). Search and the inbox are tabs too, reached from the Listen header.
 */
export function GlassTabBar({ state, navigateToTab }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { requireAuth } = useActions();
  const { profile } = useSession();
  const current = state.routes[state.index]?.name;

  const go = (name: string) => {
    haptic('selection');
    const route = state.routes.find((r) => r.name === name);
    if (route && current !== name) navigateToTab(route.key);
  };

  return (
    <View style={[styles.bar, { paddingBottom: 8 + insets.bottom }]}>
      {Platform.OS !== 'android' && <BlurView intensity={40} tint="dark" style={StyleSheet.absoluteFill} />}
      <View style={[StyleSheet.absoluteFill, styles.fill]} />
      <Item icon="home" label="Listen" active={current === 'index'} onPress={() => go('index')} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Record a pod"
        onPress={() => {
          haptic('medium');
          if (requireAuth()) router.push('/record');
        }}
        style={({ pressed }) => [styles.rec, pressed && { transform: [{ scale: 0.95 }] }]}
      >
        <View style={styles.recRing}>
          <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={styles.recDot}>
            <SiteIcon name="mic" size={26} color={colors.onAccent} />
          </LinearGradient>
        </View>
        <Text style={styles.label}>Record</Text>
      </Pressable>
      <Item
        icon="user"
        label={profile ? 'You' : 'Log in'}
        active={current === 'me'}
        onPress={() => (profile ? go('me') : router.push('/sign-in'))}
      />
    </View>
  );
}

function Item({ icon, label, active, onPress }: { icon: 'home' | 'user'; label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: active }} style={styles.item} hitSlop={6}>
      <SiteIcon name={icon} size={22} color={active ? colors.text : colors.textTertiary} />
      <Text style={[styles.label, active && styles.labelActive]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  bar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'flex-end',
    paddingTop: 6, paddingHorizontal: 28, borderTopWidth: 1, borderTopColor: colors.glassBorder,
  },
  fill: { backgroundColor: Platform.OS === 'android' ? 'rgba(5,5,5,0.94)' : 'rgba(5,5,5,0.82)' },
  item: { flex: 1, alignItems: 'center', gap: 3, paddingVertical: 6 },
  label: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 11.5, lineHeight: 14 },
  labelActive: { color: colors.text },
  rec: { alignItems: 'center', gap: 3, marginTop: -30, paddingHorizontal: 12 },
  recRing: { width: 62, height: 62, borderRadius: 31, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  recDot: {
    width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#0094F2', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 10 }, elevation: 8,
  },
});

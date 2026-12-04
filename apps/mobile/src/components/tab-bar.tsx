import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { useActions } from '@/hooks/use-actions';
import { haptic } from '@/lib/feedback';
import { accentGradient, colors, TAB_BAR_HEIGHT } from '@/theme';

const ICON_FOR: Record<string, { icon: IconName; label: string }> = {
  index: { icon: 'home', label: 'Home' },
  discover: { icon: 'search', label: 'Discover' },
  inbox: { icon: 'bell', label: 'Inbox' },
  me: { icon: 'profile', label: 'Profile' },
};

/** Floating glass tab bar with the record button in the middle, like the reference design. */
export function GlassTabBar({ state, navigateToTab, unread = 0 }: BottomTabBarProps & { unread?: number }) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { requireAuth } = useActions();
  const routes = state.routes.filter((r) => ICON_FOR[r.name]);
  const left = routes.slice(0, 2);
  const right = routes.slice(2);

  const renderTab = (route: (typeof routes)[number]) => {
    const meta = ICON_FOR[route.name]!;
    const focused = state.routes[state.index]?.key === route.key;
    return (
      <Pressable
        key={route.key}
        accessibilityRole="tab"
        accessibilityLabel={meta.label}
        accessibilityState={{ selected: focused }}
        onPress={() => {
          haptic('selection');
          if (!focused) navigateToTab(route.key);
        }}
        style={styles.tab}
      >
        <Icon name={meta.icon} size={24} color={focused ? colors.text : colors.textTertiary} strokeWidth={focused ? 2.4 : 2} />
        {route.name === 'inbox' && unread > 0 && <View style={styles.badge} />}
      </Pressable>
    );
  };

  return (
    <View style={[styles.wrap, { paddingBottom: insets.bottom + 6 }]} pointerEvents="box-none">
      <Glass style={styles.bar} intensity={55} strong>
        {left.map(renderTab)}
        <View style={styles.micSlot} />
        {right.map(renderTab)}
      </Glass>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Record a blurb"
        onPress={() => {
          haptic('medium');
          if (requireAuth()) router.push('/record');
        }}
        style={({ pressed }) => [styles.micWrap, { bottom: insets.bottom + 6 + (TAB_BAR_HEIGHT - 64) / 2 + 4, transform: [{ scale: pressed ? 0.94 : 1 }] }]}
      >
        <LinearGradient colors={accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.mic}>
          <Icon name="mic" size={28} color={colors.onAccent} strokeWidth={2.4} />
        </LinearGradient>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: 14 },
  bar: {
    height: TAB_BAR_HEIGHT, borderRadius: TAB_BAR_HEIGHT / 2, flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-around', paddingHorizontal: 8,
  },
  tab: { flex: 1, height: '100%', alignItems: 'center', justifyContent: 'center' },
  micSlot: { width: 76 },
  micWrap: { position: 'absolute', left: '50%', marginLeft: -32 },
  mic: {
    width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center',
    shadowColor: colors.accent, shadowOpacity: 0.55, shadowRadius: 18, shadowOffset: { width: 0, height: 6 }, elevation: 10,
  },
  badge: { position: 'absolute', top: 18, right: '32%', width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
});

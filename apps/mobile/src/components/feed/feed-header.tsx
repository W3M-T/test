import { TOPICS, type FeedMode } from '@poddn/core';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AccountMenu } from '@/components/account-menu';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { useUnread } from '@/hooks/use-unread';
import { useSession } from '@/providers/session';
import { useVoice } from '@/providers/voice';
import { colors, fonts } from '@/theme';

export type HomeMode = Exclude<FeedMode, 'topic'>;

const TABS: { mode: HomeMode; label: string }[] = [
  { mode: 'following', label: 'Following' },
  { mode: 'for_you', label: 'For You' },
  { mode: 'trending', label: 'Trending' },
];

/**
 * The top of Listen, as on poddn.com: the feed tabs, the account menu at the right and the
 * category row under them. The app adds hands-free mode, the inbox and search beside them.
 */
export function FeedHeader({
  mode, topic, onMode, onTopic,
}: {
  mode: HomeMode;
  topic: string | null;
  onMode: (m: HomeMode) => void;
  onTopic: (slug: string | null) => void;
}) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const router = useRouter();
  const { profile } = useSession();
  const unread = useUnread();
  const voice = useVoice(); // "always listening" (Settings) still shows what it heard
  // Narrow phones keep hands-free in the account menu, so the tabs still fit.
  const roomy = width >= 400;
  const tabMode = topic ? null : mode;

  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 12 }]} pointerEvents="box-none">
      <View style={styles.bar} pointerEvents="box-none">
        <Glass style={styles.tabs} intensity={35}>
          {TABS.map((t) => {
            const active = tabMode === t.mode;
            return (
              <Pressable
                key={t.mode}
                onPress={() => onMode(t.mode)}
                style={[styles.tab, active && styles.tabActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </Glass>
        <View style={styles.tools}>
          {(roomy || !profile) && (
            <ToolButton icon="glasses" label="Hands-free mode for glasses and earbuds" onPress={() => router.push('/hands-free')} />
          )}
          {profile && (
            <ToolButton icon="bell" label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'} dot={unread > 0} onPress={() => router.navigate('/inbox')} />
          )}
          <AccountMenu />
        </View>
      </View>

      {/* Stops short of the action rail on the right, like the website's phone layout. */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={[styles.topics, { maxWidth: width - 28 - 60 }]}
        contentContainerStyle={styles.topicsRow}
        accessibilityRole="toolbar"
        accessibilityLabel="Categories"
      >
        <Pressable onPress={() => router.navigate('/discover')} style={styles.pill} accessibilityRole="button" accessibilityLabel="Search">
          <Icon name="search" size={14} color={colors.textSecondary} />
        </Pressable>
        {TOPICS.map((t) => {
          const active = topic === t.slug;
          return (
            <Pressable
              key={t.slug}
              onPress={() => onTopic(active ? null : t.slug)}
              style={[styles.pill, active && styles.pillActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.pillText, active && styles.pillTextActive]}>{t.name}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {voice.listening && (
        <View style={styles.heard} pointerEvents="none">
          <Glass style={styles.heardInner} intensity={50}>
            <Text style={styles.heardText}>{voice.partial ? `“${voice.partial}”` : 'Listening… try “next”, “like that”, “reply”'}</Text>
          </Glass>
        </View>
      )}
    </View>
  );
}

function ToolButton({ icon, label, onPress, dot }: { icon: 'glasses' | 'bell'; label: string; onPress: () => void; dot?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}>
      <Glass style={styles.iconBtn} intensity={30}>
        <Icon name={icon} size={18} />
      </Glass>
      {dot && <View style={styles.dot} />}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10, paddingHorizontal: 14, gap: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  tabs: { flexDirection: 'row', borderRadius: 999, padding: 4, gap: 2 },
  tab: { height: 34, paddingHorizontal: 11, borderRadius: 999, justifyContent: 'center' },
  tabActive: { backgroundColor: 'rgba(255,255,255,0.16)' },
  tabText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 13.5 },
  tabTextActive: { color: colors.text, fontFamily: fonts.extrabold },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', top: 2, right: 2, width: 9, height: 9, borderRadius: 5, backgroundColor: colors.accent, borderWidth: 1.5, borderColor: colors.bg },
  topics: { alignSelf: 'flex-start', flexGrow: 0 },
  topicsRow: { gap: 8, paddingVertical: 2, paddingRight: 2 },
  pill: {
    height: 28, paddingHorizontal: 12, borderRadius: 999, flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  pillActive: { backgroundColor: '#fff', borderColor: '#fff' },
  pillText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12.5 },
  pillTextActive: { color: colors.bg },
  heard: { alignItems: 'center' },
  heardInner: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  heardText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14 },
});

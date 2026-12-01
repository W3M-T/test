import { useQuery } from '@tanstack/react-query';
import { Tabs } from 'expo-router/js-tabs';
import { GlassTabBar } from '@/components/tab-bar';
import { getApi } from '@/lib/api';
import { useSession } from '@/providers/session';
import { colors } from '@/theme';

export default function TabsLayout() {
  const { profile } = useSession();
  const notifications = useQuery({
    queryKey: ['notifications', profile?.id],
    queryFn: () => getApi().getNotifications(),
    enabled: !!profile,
    refetchInterval: 60_000,
  });
  const unread = (notifications.data ?? []).filter((n) => !n.read_at).length;
  return (
    <Tabs
      tabBar={(props) => <GlassTabBar {...props} unread={unread} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home' }} />
      <Tabs.Screen name="discover" options={{ title: 'Discover' }} />
      <Tabs.Screen name="inbox" options={{ title: 'Inbox' }} />
      <Tabs.Screen name="me" options={{ title: 'Profile' }} />
    </Tabs>
  );
}

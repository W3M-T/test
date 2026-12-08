import { Tabs } from 'expo-router/js-tabs';
import { GlassTabBar } from '@/components/tab-bar';
import { colors } from '@/theme';

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={(props) => <GlassTabBar {...props} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}
    >
      <Tabs.Screen name="index" options={{ title: 'Listen' }} />
      <Tabs.Screen name="discover" options={{ title: 'Search' }} />
      <Tabs.Screen name="inbox" options={{ title: 'Inbox' }} />
      <Tabs.Screen name="me" options={{ title: 'You' }} />
    </Tabs>
  );
}

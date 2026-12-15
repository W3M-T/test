import {
  PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold, useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { DarkTheme, SplashScreen, ThemeProvider, usePathname, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';
import { routeForNotification } from '@/lib/push';
import { resetCardStore } from '@/lib/card-store';
import { track } from '@/lib/analytics';
import { useEffect, useRef, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StoreShotInsets } from '@/lib/store-shot-insets';
import { ActionSheetProvider } from '@/providers/action-sheet';
import { PlayerProvider, usePlayerControls } from '@/providers/player';
import { SessionProvider, useSession } from '@/providers/session';
import { SettingsProvider } from '@/providers/settings';
import { ToastProvider } from '@/providers/toast';
import { VoiceProvider } from '@/providers/voice';
import { initMonitoring, wrapRoot } from '@/lib/monitoring';
import { startupUpdate, useLiveUpdates } from '@/lib/live-updates';
import { colors } from '@/theme';

export { ErrorBoundary } from '@/components/error-boundary';

initMonitoring();

SplashScreen.preventAutoHideAsync().catch(() => {});

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.bg, primary: colors.accent, text: colors.text, border: colors.border },
};

function NotificationRouter() {
  const router = useRouter();
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const go = (data: Record<string, unknown> | undefined) => {
      const route = routeForNotification(data);
      if (route) router.push(route as never);
    };
    Notifications.getLastNotificationResponseAsync().then((r) => r && go(r.notification.request.content.data)).catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener((r) => go(r.notification.request.content.data));
    return () => sub.remove();
  }, [router]);
  return null;
}

function OnboardingGate() {
  const { profile, onboarded, loading } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  /** Set while a navigation to /onboarding is in flight, so profile refreshes can't stack the screen. */
  const pending = useRef(false);
  const profileId = profile?.id ?? null;
  const onOnboarding = pathname === '/onboarding';
  useEffect(() => {
    if (onOnboarding || loading || !profileId || onboarded) {
      pending.current = false;
      return;
    }
    if (pending.current) return;
    pending.current = true;
    // push, not replace: onboarding closes with router.back(), and on a cold start the feed is
    // the only screen under it. Re-runs (e.g. sign-in's own back() popping it) push it once again.
    router.push('/onboarding');
  }, [onOnboarding, loading, profileId, onboarded, router]);
  return null;
}

/**
 * Everything cached belongs to the signed-in account. When it changes, drop the previous
 * account's queries, optimistic likes/follows and play queue.
 */
function AccountScope() {
  const { profile, loading } = useSession();
  const qc = useQueryClient();
  const controls = usePlayerControls();
  const prev = useRef<string | null | undefined>(undefined);
  const id = profile?.id ?? null;
  useEffect(() => {
    if (loading) return;
    const before = prev.current;
    prev.current = id;
    if (before === undefined || before === id) return;
    resetCardStore();
    if (before === null) {
      // Signed in: refetch what was loaded signed-out so likes, follows and blocks apply.
      qc.invalidateQueries();
      return;
    }
    // Signed out, or a different account: like queryClient.clear(), but screens that stay mounted
    // (settings, a thread) refetch as the new viewer instead of keeping the old account's data.
    controls.reset();
    qc.getMutationCache().clear();
    qc.removeQueries({ type: 'inactive' });
    qc.resetQueries({ type: 'active' });
  }, [id, loading, qc, controls]);
  return null;
}

/** Picks up published app updates (lib/live-updates). */
function LiveUpdates() {
  useLiveUpdates();
  return null;
}

function RootLayout() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold,
  });

  // A cold start first looks for a newer update and, if it arrives within a few seconds, reloads
  // into it behind the splash screen (lib/live-updates), so nobody starts on old code.
  const [updateChecked, setUpdateChecked] = useState(false);
  useEffect(() => {
    void startupUpdate().finally(() => setUpdateChecked(true));
  }, []);

  useEffect(() => {
    if (updateChecked && (fontsLoaded || fontError)) SplashScreen.hideAsync().catch(() => {});
  }, [updateChecked, fontsLoaded, fontError]);

  useEffect(() => {
    track('app_open', { platform: Platform.OS });
  }, []);

  if (!fontsLoaded && !fontError) return null;

  return (
    <StoreShotInsets>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider value={theme}>
            <SettingsProvider>
              <SessionProvider>
                <ToastProvider>
                  <ActionSheetProvider>
                  <PlayerProvider>
                    <VoiceProvider>
                      <StatusBar style="light" />
                      <OnboardingGate />
                      <AccountScope />
                      <LiveUpdates />
                      <NotificationRouter />
                      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'slide_from_right' }}>
                        <Stack.Screen name="(tabs)" />
                        <Stack.Screen name="record" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
                        <Stack.Screen name="hands-free" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
                        <Stack.Screen name="sign-in" options={{ presentation: 'modal' }} />
                        <Stack.Screen name="wwtb" options={{ contentStyle: { backgroundColor: '#050505' } }} />
                        <Stack.Screen name="onboarding" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
                        <Stack.Screen
                          name="report"
                          options={{
                            presentation: 'formSheet',
                            sheetGrabberVisible: true,
                            sheetAllowedDetents: [0.85, 1],
                            sheetCornerRadius: 28,
                            contentStyle: { backgroundColor: colors.bgRaised },
                          }}
                        />
                        <Stack.Screen
                          name="comments/[id]"
                          options={{
                            presentation: 'formSheet',
                            sheetGrabberVisible: true,
                            sheetAllowedDetents: [0.65, 1],
                            sheetCornerRadius: 28,
                            contentStyle: { backgroundColor: colors.bgRaised },
                          }}
                        />
                      </Stack>
                    </VoiceProvider>
                  </PlayerProvider>
                  </ActionSheetProvider>
                </ToastProvider>
              </SessionProvider>
            </SettingsProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </GestureHandlerRootView>
    </StoreShotInsets>
  );
}

export default wrapRoot(RootLayout);

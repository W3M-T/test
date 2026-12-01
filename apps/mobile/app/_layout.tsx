import {
  PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold, useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, SplashScreen, ThemeProvider, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import * as Notifications from 'expo-notifications';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';
import { routeForNotification } from '@/lib/push';
import { track } from '@/lib/analytics';
import { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ActionSheetProvider } from '@/providers/action-sheet';
import { PlayerProvider } from '@/providers/player';
import { SessionProvider, useSession } from '@/providers/session';
import { SettingsProvider } from '@/providers/settings';
import { ToastProvider } from '@/providers/toast';
import { VoiceProvider } from '@/providers/voice';
import { initMonitoring, wrapRoot } from '@/lib/monitoring';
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
  useEffect(() => {
    if (!loading && profile && !onboarded) router.push('/onboarding');
  }, [loading, profile, onboarded, router]);
  return null;
}

function RootLayout() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    track('app_open', { platform: Platform.OS });
  }, []);

  if (!fontsLoaded && !fontError) return null;

  return (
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
                    <NotificationRouter />
                    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'slide_from_right' }}>
                      <Stack.Screen name="(tabs)" />
                      <Stack.Screen name="record" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
                      <Stack.Screen name="hands-free" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
                      <Stack.Screen name="sign-in" options={{ presentation: 'modal' }} />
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
  );
}

export default wrapRoot(RootLayout);

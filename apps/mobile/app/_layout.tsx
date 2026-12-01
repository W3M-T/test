import {
  PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold, useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, SplashScreen, ThemeProvider, useRouter } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { PlayerProvider } from '@/providers/player';
import { SessionProvider, useSession } from '@/providers/session';
import { SettingsProvider } from '@/providers/settings';
import { ToastProvider } from '@/providers/toast';
import { VoiceProvider } from '@/providers/voice';
import { colors } from '@/theme';

SplashScreen.preventAutoHideAsync().catch(() => {});

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.bg, card: colors.bg, primary: colors.accent, text: colors.text, border: colors.border },
};

function OnboardingGate() {
  const { profile, onboarded, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading && profile && !onboarded) router.push('/onboarding');
  }, [loading, profile, onboarded, router]);
  return null;
}

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular, PlusJakartaSans_500Medium, PlusJakartaSans_600SemiBold, PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold,
  });

  useEffect(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <GestureHandlerRootView style={{ flex: 1, backgroundColor: colors.bg }}>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider value={theme}>
          <SettingsProvider>
            <SessionProvider>
              <ToastProvider>
                <PlayerProvider>
                  <VoiceProvider>
                    <StatusBar style="light" />
                    <OnboardingGate />
                    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'slide_from_right' }}>
                      <Stack.Screen name="(tabs)" />
                      <Stack.Screen name="record" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
                      <Stack.Screen name="hands-free" options={{ presentation: 'fullScreenModal', animation: 'fade' }} />
                      <Stack.Screen name="sign-in" options={{ presentation: 'modal' }} />
                      <Stack.Screen name="onboarding" options={{ presentation: 'fullScreenModal', gestureEnabled: false }} />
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
              </ToastProvider>
            </SessionProvider>
          </SettingsProvider>
        </ThemeProvider>
      </QueryClientProvider>
    </GestureHandlerRootView>
  );
}

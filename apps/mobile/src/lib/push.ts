/**
 * Push notifications.
 *  - Never prompts on sign-in: we only register if permission is already granted, and ask
 *    from a soft prompt in the Inbox ("Hear when people reply").
 *  - Tokens are owned by one account at a time (server keys push_tokens by token), and the
 *    token is unregistered on sign-out so a shared phone stops getting the old account's pushes.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { PoddnApi } from './api';

const TOKEN_KEY = 'poddn.pushToken';

export function pushSupported(api: PoddnApi) {
  return Platform.OS !== 'web' && Device.isDevice && api.mode === 'live' && !!Constants.expoConfig?.extra?.eas?.projectId;
}

export async function pushPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  if (Platform.OS === 'web') return 'denied';
  const { status } = await Notifications.getPermissionsAsync();
  return status;
}

/** Register this device. With prompt=false it only registers if permission was already granted. */
export async function registerForPush(api: PoddnApi, { prompt = false } = {}): Promise<boolean> {
  if (!pushSupported(api)) return false;
  let status = await pushPermission();
  if (status !== 'granted' && prompt) status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return false;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Activity', importance: Notifications.AndroidImportance.DEFAULT });
  }
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string;
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await api.registerPushToken(token, Platform.OS);
  await AsyncStorage.setItem(TOKEN_KEY, token);
  return true;
}

export async function unregisterPush(api: PoddnApi) {
  const token = await AsyncStorage.getItem(TOKEN_KEY).catch(() => null);
  if (!token) return;
  await api.unregisterPushToken(token).catch(() => {});
  await AsyncStorage.removeItem(TOKEN_KEY).catch(() => {});
  if (Platform.OS !== 'web') Notifications.setBadgeCountAsync(0).catch(() => {});
}

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: true }),
  });
}

/** Where a tapped notification should take the user. */
export function routeForNotification(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null;
  // WWTB (team members): the board page, inside the app.
  if (typeof data.wwtb === 'string' && data.wwtb.startsWith('/')) return `/wwtb?path=${encodeURIComponent(data.wwtb)}`;
  if (typeof data.blurb_id === 'string') return `/blurb/${data.blurb_id}?autoplay=1`;
  if (typeof data.handle === 'string') return `/u/${data.handle}`;
  if (typeof data.url === 'string' && data.url.startsWith('/')) return data.url;
  return '/inbox';
}

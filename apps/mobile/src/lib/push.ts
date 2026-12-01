import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import type { PoddnApi } from './api';

/** Best-effort: register this device for push (needs an EAS project id + a real device). */
export async function registerForPush(api: PoddnApi) {
  if (Platform.OS === 'web' || !Device.isDevice || api.mode === 'demo') return;
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  if (!projectId) return;
  const { status } = await Notifications.getPermissionsAsync();
  const granted = status === 'granted' || (await Notifications.requestPermissionsAsync()).status === 'granted';
  if (!granted) return;
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Activity', importance: Notifications.AndroidImportance.DEFAULT });
  }
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  await api.registerPushToken(token, Platform.OS);
}

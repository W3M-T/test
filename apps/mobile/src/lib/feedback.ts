/**
 * Non-visual feedback: earcons + haptics. When the screen is off (glasses, pocket) these
 * are how the user knows an action landed.
 */
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

const SOURCES = {
  like: require('../../assets/earcons/like.wav'),
  save: require('../../assets/earcons/save.wav'),
  next: require('../../assets/earcons/next.wav'),
  error: require('../../assets/earcons/error.wav'),
  posted: require('../../assets/earcons/posted.wav'),
  'listen-start': require('../../assets/earcons/listen-start.wav'),
  'listen-stop': require('../../assets/earcons/listen-stop.wav'),
  'record-start': require('../../assets/earcons/record-start.wav'),
} as const;

export type Earcon = keyof typeof SOURCES;

const players = new Map<Earcon, AudioPlayer>();
let enabled = true;

export function setEarconsEnabled(on: boolean) {
  enabled = on;
}

export function earcon(name: Earcon) {
  if (!enabled) return;
  try {
    let p = players.get(name);
    if (!p) {
      p = createAudioPlayer(SOURCES[name]);
      p.volume = 0.7;
      players.set(name, p);
    }
    p.seekTo(0);
    p.play();
  } catch {
    // Earcons are best-effort.
  }
}

export function haptic(kind: 'light' | 'medium' | 'success' | 'warning' | 'selection' = 'light') {
  if (Platform.OS === 'web') return;
  switch (kind) {
    case 'selection': Haptics.selectionAsync(); break;
    case 'success': Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success); break;
    case 'warning': Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning); break;
    case 'medium': Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium); break;
    default: Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  }
}

/** Earcon + haptic together, the standard confirmation for an action. */
export function confirm(name: Earcon, kind: Parameters<typeof haptic>[0] = 'light') {
  earcon(name);
  haptic(kind);
}

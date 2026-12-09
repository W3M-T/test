import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_CAPTION_SIZE, DEFAULT_SETTINGS, parseCaptionSize, parseSoundPref, type CaptionSize, type SoundPref, type UserSettings } from '@poddn/core';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { setEarconsEnabled } from '@/lib/feedback';

const KEY = 'poddn.settings.v1';
/** Sound on or off in the feed, as last chosen on this device. Absent until someone chooses. */
const SOUND_KEY = 'poddn.sound.v1';
const CAPTIONS_KEY = 'poddn.captions.v1';

interface SettingsContextValue {
  settings: UserSettings;
  update: (patch: Partial<UserSettings>) => void;
  ready: boolean;
  /**
   * Whether this person last had the sound on or off in the feed, kept on this device. Null until
   * they choose: the feed starts silent, with big captions, on first launch.
   */
  sound: SoundPref | null;
  setSound: (pref: SoundPref) => void;
  /** Big-caption size in the feed (Standard, Large or Off), kept on this device. */
  captionSize: CaptionSize;
  setCaptionSize: (size: CaptionSize) => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const [sound, setSoundState] = useState<SoundPref | null>(null);
  const [captionSize, setCaptionSizeState] = useState<CaptionSize>(DEFAULT_CAPTION_SIZE);

  useEffect(() => {
    AsyncStorage.multiGet([KEY, SOUND_KEY, CAPTIONS_KEY])
      .then((rows) => {
        const got = new Map(rows);
        const raw = got.get(KEY);
        setSoundState(parseSoundPref(got.get(SOUND_KEY)));
        setCaptionSizeState(parseCaptionSize(got.get(CAPTIONS_KEY)));
        if (raw) setSettings({ ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<UserSettings>) });
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    setEarconsEnabled(settings.earcons);
  }, [settings.earcons]);

  const update = useCallback((patch: Partial<UserSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      AsyncStorage.setItem(KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  }, []);

  const setSound = useCallback((pref: SoundPref) => {
    setSoundState(pref);
    AsyncStorage.setItem(SOUND_KEY, pref).catch(() => {});
  }, []);

  const setCaptionSize = useCallback((size: CaptionSize) => {
    setCaptionSizeState(size);
    AsyncStorage.setItem(CAPTIONS_KEY, size).catch(() => {});
  }, []);

  const value = useMemo(
    () => ({ settings, update, ready, sound, setSound, captionSize, setCaptionSize }),
    [settings, update, ready, sound, setSound, captionSize, setCaptionSize],
  );
  return <SettingsContext.Provider value={value}>{children}</SettingsContext.Provider>;
}

export function useSettings() {
  const ctx = useContext(SettingsContext);
  if (!ctx) throw new Error('useSettings outside SettingsProvider');
  return ctx;
}

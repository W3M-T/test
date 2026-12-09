'use client';
/**
 * Hands-free controls (narrator, voice commands) only make sense where there's no handy
 * screen to tap: VR/XR headsets and glasses. Phones and computers get the plain feed.
 */
import { useEffect, useState } from 'react';

const HEADSET_UA = /OculusBrowser|Meta\s?Quest|\bQuest\b|Pico|Wolvic|Firefox Reality|HoloLens|Magic\s?Leap|Android XR|\bXR\b|\bVR\b/i;

export function isHeadsetBrowser(ua: string): boolean {
  return HEADSET_UA.test(ua);
}

const OVERRIDE_KEY = 'poddn.handsfree';

/**
 * Whether this browser is a headset or glasses, right now. Glasses browsers we can't recognise can
 * opt in with ?handsfree=1 (remembered on the device); ?handsfree=0 opts out.
 */
export function detectHandsFree(): boolean {
  if (typeof window === 'undefined') return false;
  const param = new URLSearchParams(window.location.search).get('handsfree');
  try {
    if (param === '1') localStorage.setItem(OVERRIDE_KEY, '1');
    if (param === '0') localStorage.setItem(OVERRIDE_KEY, '0');
  } catch { /* storage blocked: the override just won't stick */ }
  let stored: string | null = null;
  try { stored = localStorage.getItem(OVERRIDE_KEY); } catch { /* ignore */ }
  if (param === '1' || param === '0') stored = param;
  return stored === '1' ? true : stored === '0' ? false : isHeadsetBrowser(navigator.userAgent);
}

/**
 * True on headsets (see detectHandsFree). False during SSR and the first render; `null` from
 * `useHandsFreeKnown` until the browser has been looked at.
 */
export function useHandsFreeKnown(): boolean | null {
  const [on, setOn] = useState<boolean | null>(null);
  useEffect(() => { setOn(detectHandsFree()); }, []);
  return on;
}

export function useHandsFreeDevice(): boolean {
  return useHandsFreeKnown() ?? false;
}

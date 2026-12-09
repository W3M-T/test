import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

function useA11yFlag(read: () => Promise<boolean>, event: 'screenReaderChanged' | 'reduceMotionChanged'): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    // On the web build react-native-web answers "yes" to everything here, so it can't be trusted.
    if (Platform.OS === 'web') return;
    let live = true;
    read().then((v) => { if (live) setOn(!!v); }).catch(() => {});
    const sub = AccessibilityInfo.addEventListener(event, (v) => setOn(!!v));
    return () => { live = false; sub.remove(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [event]);
  return on;
}

/** VoiceOver or TalkBack is on: pods play with sound and the whole transcript is there as text. */
export function useScreenReader(): boolean {
  return useA11yFlag(() => AccessibilityInfo.isScreenReaderEnabled(), 'screenReaderChanged');
}

/** Reduce Motion is on: captions swap as whole phrases, with no pulse or word sweep. */
export function useReduceMotion(): boolean {
  return useA11yFlag(() => AccessibilityInfo.isReduceMotionEnabled(), 'reduceMotionChanged');
}

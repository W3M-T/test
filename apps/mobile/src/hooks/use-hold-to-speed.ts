import { useCallback, useEffect, useRef, useState } from 'react';
import { haptic } from '@/lib/feedback';
import { usePlayerControls } from '@/providers/player';

/** How long a finger has to stay down before the pod speeds up (a tap stays a tap). */
export const HOLD_DELAY_MS = 250;

/**
 * Hold-to-speed, like Instagram: keep a finger on the pod and it plays at 2× until you let go.
 * Spread `pressProps` on a Pressable (the orb area, the card). Buttons and the waveform inside
 * take their own touches, so holding those does what they do; only the waveform moves time.
 * A pod that was paused plays while held and pauses again on release. Lifting the finger, or the
 * feed taking the touch for a swipe, ends it.
 */
export function useHoldToSpeed({ enabled, playing }: { enabled: boolean; playing: boolean }) {
  const controls = usePlayerControls();
  const [holding, setHolding] = useState(false);
  const held = useRef<{ wasPaused: boolean } | null>(null);

  const end = useCallback(() => {
    const h = held.current;
    if (!h) return;
    held.current = null;
    setHolding(false);
    controls.boost(false);
    if (h.wasPaused) controls.pause();
  }, [controls]);

  const onLongPress = useCallback(() => {
    if (!enabled || held.current) return;
    held.current = { wasPaused: !playing };
    setHolding(true);
    controls.boost(true);
    if (!playing) controls.play();
    haptic('light');
  }, [enabled, playing, controls]);

  // Scrolled away (or the pod changed) mid-hold: put the speed back.
  useEffect(() => {
    if (!enabled) end();
  }, [enabled, end]);
  useEffect(() => end, [end]);

  return {
    holding,
    pressProps: { delayLongPress: HOLD_DELAY_MS, onLongPress, onPressOut: end },
  };
}

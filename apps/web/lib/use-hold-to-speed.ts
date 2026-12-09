'use client';
import { useCallback, useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';

/** Speed while a finger (or the mouse) is held on the pod, like Instagram's hold-to-speed-up. */
export const HOLD_RATE = 2;
/** How long the press has to last before it speeds up, so a tap stays a tap. */
export const HOLD_DELAY_MS = 250;
/** Moving further than this before the hold starts makes it a swipe (scrolling the feed). */
const MOVE_SLOP_PX = 10;
/**
 * Presses that start on these keep their own meaning: buttons and links do what they do, and the
 * waveform (role="slider") is the only thing that moves time.
 */
const OWN_PRESS = 'button, a, input, textarea, select, label, summary, [role="slider"], [role="menu"], [role="dialog"], [data-no-hold]';

export interface HoldControls {
  /** Hold-to-speed only works on the pod that's playing (the active slide). */
  enabled: boolean;
  playing: boolean;
  /** The listener's own speed, put back on release. */
  rate: number;
  setRate: (rate: number) => void;
  play: () => void;
  pause: () => void;
}

/**
 * Press and hold anywhere on the pod's stage (the orb or the card, but not its buttons or the
 * waveform) to hear it at 2× until you let go. A paused pod plays while held and pauses again on
 * release; the click that ends a hold doesn't also toggle play. Spread `handlers` on the stage.
 */
export function useHoldToSpeed(controls: HoldControls) {
  const [holding, setHolding] = useState(false);
  const latest = useRef(controls);
  latest.current = controls;
  const pending = useRef<{ id: number; x: number; y: number; timer: number } | null>(null);
  const held = useRef<{ wasPaused: boolean } | null>(null);
  const swallowClick = useRef(false);

  const cancelPending = useCallback(() => {
    if (!pending.current) return;
    window.clearTimeout(pending.current.timer);
    pending.current = null;
  }, []);

  const end = useCallback(() => {
    cancelPending();
    const h = held.current;
    if (!h) return;
    held.current = null;
    setHolding(false);
    const c = latest.current;
    c.setRate(c.rate);
    if (h.wasPaused) c.pause();
    // The click that follows this release (if any) belongs to the hold, not to play/pause.
    window.setTimeout(() => { swallowClick.current = false; }, 400);
  }, [cancelPending]);

  const onPointerDown = useCallback((e: PointerEvent<HTMLElement>) => {
    if (!latest.current.enabled || !e.isPrimary || (e.pointerType === 'mouse' && e.button !== 0)) return;
    if ((e.target as Element | null)?.closest?.(OWN_PRESS)) return;
    cancelPending();
    const timer = window.setTimeout(() => {
      pending.current = null;
      const c = latest.current;
      if (!c.enabled) return;
      held.current = { wasPaused: !c.playing };
      swallowClick.current = true;
      setHolding(true);
      c.setRate(Math.max(HOLD_RATE, c.rate));
      if (!c.playing) c.play();
      navigator.vibrate?.(10);
    }, HOLD_DELAY_MS);
    pending.current = { id: e.pointerId, x: e.clientX, y: e.clientY, timer };
  }, [cancelPending]);

  const onPointerMove = useCallback((e: PointerEvent<HTMLElement>) => {
    const p = pending.current;
    if (p && p.id === e.pointerId && Math.hypot(e.clientX - p.x, e.clientY - p.y) > MOVE_SLOP_PX) cancelPending();
  }, [cancelPending]);

  const onClickCapture = useCallback((e: MouseEvent<HTMLElement>) => {
    if (!swallowClick.current) return;
    swallowClick.current = false;
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // A long press would otherwise open the phone's context menu (or select text) mid-hold.
  const onContextMenu = useCallback((e: MouseEvent<HTMLElement>) => {
    if (held.current || pending.current) e.preventDefault();
  }, []);

  // Scrolled to another pod mid-hold, or left the page: put the speed back.
  useEffect(() => {
    if (!controls.enabled) end();
  }, [controls.enabled, end]);
  useEffect(() => () => end(), [end]);

  return {
    holding,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: end,
      onPointerCancel: end,
      onPointerLeave: end,
      onClickCapture,
      onContextMenu,
    },
  };
}

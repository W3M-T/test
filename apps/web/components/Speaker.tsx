'use client';
/**
 * The speaker behind a pod's captions: it takes the topic's colour and its cone moves with the voice.
 * The shape and the movement come from @poddn/core (speaker.ts); this paints them on a canvas.
 *
 * It only draws while something is moving. Paused, or on a page that isn't playing, it settles to
 * rest and stops. With reduced motion it stays at rest. Hidden from screen readers.
 */
import { drawSpeaker, SPEAKER_REACH, SPEAKER_REST, speakerPoseAt, type SpeakerCircle, type SpeakerMotion, type SpeakerPose } from '@poddn/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Smaller than this it's a smudge: on the shortest screens the words have the room to themselves. */
const MIN_SIZE = 64;
/** How long a jump (pause, seek, sound switched on) takes to ease out, in ms. */
const EASE_MS = 160;

function paint(ctx: CanvasRenderingContext2D, circles: SpeakerCircle[]) {
  const alphaHex = (a: number) => Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16).padStart(2, '0');
  for (const c of circles) {
    ctx.globalAlpha = c.alpha;
    ctx.beginPath();
    ctx.arc(c.x, c.y, Math.max(0, c.r), 0, 2 * Math.PI);
    if ('stroke' in c) {
      ctx.lineWidth = c.width;
      ctx.strokeStyle = c.stroke;
      ctx.stroke();
      continue;
    }
    const f = c.fill;
    if (typeof f === 'string') ctx.fillStyle = f;
    else {
      const g = f.kind === 'linear'
        ? ctx.createLinearGradient(f.x0, f.y0, f.x1, f.y1)
        : ctx.createRadialGradient(f.fx, f.fy, 0, f.cx, f.cy, f.r);
      for (const [at, color, alpha] of f.stops) g.addColorStop(at, color + alphaHex(alpha));
      ctx.fillStyle = g;
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

export function Speaker({ hue, motion, timeMs, playing, children }: {
  hue: number;
  /** The whole pod's movement, or null while it isn't playing (at rest). */
  motion: SpeakerMotion | null;
  timeMs: number;
  playing: boolean;
  /** Drawn over the middle (the paused mark). */
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState(0);
  const now = useRef({ hue, motion, timeMs, playing, size });
  now.current = { hue, motion, timeMs, playing, size };
  const wake = useRef<() => void>(() => undefined);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const s = Math.floor(Math.min(el.clientWidth * 0.86, el.clientHeight));
      setSize(s < MIN_SIZE ? 0 : s);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0;
    let at = 0;
    let shown: SpeakerPose = { ...SPEAKER_REST };
    let off: SpeakerPose = { ...SPEAKER_REST };
    let last: { motion: SpeakerMotion | null; timeMs: number; moving: boolean } = { motion: null, timeMs: 0, moving: false };

    const draw = () => {
      const { size: s, hue: h } = now.current;
      const ctx = canvas.current?.getContext('2d');
      if (!ctx || !s) return;
      // Past 2 the extra pixels cost a phone's battery and can't be seen on something this soft.
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const side = Math.ceil(s * SPEAKER_REACH);
      const px = Math.round(side * dpr);
      if (ctx.canvas.width !== px) { ctx.canvas.width = px; ctx.canvas.height = px; }
      ctx.setTransform(px / side, 0, 0, px / side, 0, 0);
      ctx.clearRect(0, 0, side, side);
      paint(ctx, drawSpeaker(h, shown, side / 2, side / 2, s / 2));
    };

    const frame = (t: number) => {
      // 120 Hz screens: the movement is worked out 60 times a second, so every other frame is enough.
      if (at && t - at < 10) { raf = requestAnimationFrame(frame); return; }
      const dt = at ? Math.min(100, t - at) : 16;
      at = t;
      const cur = now.current;
      const moving = cur.playing && !!cur.motion && !calm.matches;
      const target = moving ? speakerPoseAt(cur.motion, cur.timeMs) : SPEAKER_REST;
      // Started, stopped, jumped, or swapped to the real sound: carry on from where the cone is.
      if (moving !== last.moving || (moving && (cur.motion !== last.motion || Math.abs(cur.timeMs - last.timeMs) > 400))) {
        off = { x: shown.x - target.x, glow: shown.glow - target.glow, buzz: shown.buzz - target.buzz };
      }
      last = { motion: cur.motion, timeMs: cur.timeMs, moving };
      const k = Math.exp(-dt / EASE_MS);
      off = { x: off.x * k, glow: off.glow * k, buzz: off.buzz * k };
      const settled = !moving && Math.abs(off.x) + Math.abs(off.glow) + Math.abs(off.buzz) < 0.004;
      shown = settled ? { ...SPEAKER_REST } : { x: target.x + off.x, glow: target.glow + off.glow, buzz: target.buzz + off.buzz };
      draw();
      raf = settled ? 0 : requestAnimationFrame(frame);
      if (settled) at = 0;
    };
    wake.current = () => { if (!raf) raf = requestAnimationFrame(frame); };
    wake.current();
    return () => { if (raf) cancelAnimationFrame(raf); wake.current = () => undefined; };
  }, []);

  // Something changed that a sleeping speaker wouldn't notice.
  useEffect(() => { wake.current(); }, [playing, motion, hue, size]);

  const side = Math.ceil(size * SPEAKER_REACH);
  return (
    <div className="speaker" ref={box} aria-hidden>
      <canvas ref={canvas} style={{ width: side, height: side }} hidden={!size} />
      {children}
    </div>
  );
}

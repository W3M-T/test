'use client';
/** A modal sheet: centred on desktop, a bottom sheet on phones. Escape or a tap outside closes it. */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Once per opening: focus inside, Escape closes, focus goes back where it was on close.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    // [data-autofocus] wins, focused without scrolling (so a long sheet still opens at the top).
    const preferred = ref.current?.querySelector<HTMLElement>('[data-autofocus]');
    if (preferred) preferred.focus({ preventScroll: true });
    else ref.current?.querySelector<HTMLElement>('input, textarea, button:not([data-close]), a')?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current(); } };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, []);
  // Portalled to <body>: cards and rails use backdrop-filter and z-index, which would trap a
  // fixed overlay inside them (and put the phone's bottom nav on top of it).
  return createPortal(
    <div className="sheet-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="glass sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        <h2 id={titleId}>{title}</h2>
        {children}
      </div>
    </div>,
    document.body,
  );
}

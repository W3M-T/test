'use client';
/**
 * A modal sheet: centred on desktop, a bottom sheet on phones. Escape or a tap outside closes it.
 * `variant="panel"`: a tall sheet on phones and a panel docked on the right on desktop, laid out by
 * its children (the conversation panel).
 * Sheets stack (a report sheet opened from the conversation panel): Escape, Tab and outside taps
 * only ever act on the top one.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CloseIcon } from './Icons';

const stack: string[] = [];
const isTop = (id: string) => stack[stack.length - 1] === id;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), audio[controls], [tabindex]:not([tabindex="-1"])';

export function Sheet({ title, onClose, children, variant = 'dialog', header, closeButton = variant === 'panel' }: {
  /** The dialog's accessible name; shown as the heading unless `header` replaces it. */
  title: string;
  onClose: () => void;
  children: ReactNode;
  variant?: 'dialog' | 'panel';
  /** Replaces the visible heading (the title stays as the accessible name). */
  header?: ReactNode;
  closeButton?: boolean;
}) {
  const titleId = useId();
  const ref = useRef<HTMLDivElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;
  // Once per opening: focus inside, Escape closes, focus goes back where it was on close.
  useEffect(() => {
    stack.push(titleId);
    const before = document.activeElement as HTMLElement | null;
    // [data-autofocus] wins, focused without scrolling (so a long sheet still opens at the top).
    const preferred = ref.current?.querySelector<HTMLElement>('[data-autofocus]');
    if (preferred) preferred.focus({ preventScroll: true });
    else ref.current?.querySelector<HTMLElement>('input, textarea, button:not([data-close]), a')?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (!isTop(titleId)) return;
      if (e.key === 'Escape') { e.stopPropagation(); close.current(); return; }
      if (e.key !== 'Tab' || !ref.current) return;
      // Keep Tab inside the sheet.
      const items = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (items.length === 0) return;
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || !ref.current.contains(active))) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (active === last || !ref.current.contains(active))) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      const i = stack.lastIndexOf(titleId);
      if (i >= 0) stack.splice(i, 1);
      before?.focus?.();
    };
  }, [titleId]);
  // Portalled to <body>: cards and rails use backdrop-filter and z-index, which would trap a
  // fixed overlay inside them (and put the phone's bottom nav on top of it).
  return createPortal(
    <div className={`sheet-backdrop${variant === 'panel' ? ' sheet-backdrop-panel' : ''}`}
      onMouseDown={(e) => { if (e.target === e.currentTarget && isTop(titleId)) onClose(); }}>
      <div className={`glass sheet${variant === 'panel' ? ' sheet-panel' : ''}`} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref}>
        {header ? <h2 id={titleId} className="sr-only">{title}</h2> : <h2 id={titleId}>{title}</h2>}
        {header}
        {closeButton && (
          <button type="button" className="sheet-close" data-close onClick={onClose} aria-label="Close">
            <CloseIcon size={18} />
          </button>
        )}
        {children}
      </div>
    </div>,
    document.body,
  );
}

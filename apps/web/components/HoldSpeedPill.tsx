import { HOLD_RATE } from '@/lib/use-hold-to-speed';

/** "▶▶ 2×" at the top of the pod while it's held (lib/use-hold-to-speed). */
export function HoldSpeedPill({ holding, rate = 1 }: { holding: boolean; rate?: number }) {
  if (!holding) return null;
  return (
    <div className="hold-speed" role="status">
      <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="currentColor">
        <path d="M3 5.5v13a1 1 0 0 0 1.55.83L13 13.6v4.9a1 1 0 0 0 1.55.83l9-6a1 1 0 0 0 0-1.66l-9-6A1 1 0 0 0 13 6.5v4.9L4.55 4.67A1 1 0 0 0 3 5.5Z" />
      </svg>
      {Math.max(HOLD_RATE, rate)}×
    </div>
  );
}

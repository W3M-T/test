// Inline SVGs from the design files. Gradient fills reference the shared <defs> in the root layout.

export function GradientDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <linearGradient id="pg" gradientUnits="userSpaceOnUse" x1="0" y1="105" x2="0" y2="377">
          <stop offset="0" stopColor="#11E8F9" />
          <stop offset="1" stopColor="#0094F2" />
        </linearGradient>
        <linearGradient id="wg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#11E8F9" />
          <stop offset="1" stopColor="#0094F2" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function Logo({ height = 26 }: { height?: number }) {
  return (
    <svg width={(height * 520.3) / 649} height={height} viewBox="0 0 520.3 649" aria-hidden="true">
      <path fill="#fff" d="M0 0H328.1A246.2 246.2 0 0 1 325.4 481H112V649H0V236H49V396H316.8A160.2 160.2 0 0 0 319.9 86H0Z" />
      <g fill="url(#pg)">
        <rect x="65" y="212" width="34" height="68" rx="17" />
        <rect x="115" y="192" width="36" height="109" rx="18" />
        <rect x="169" y="157" width="37" height="178" rx="18.5" />
        <rect x="225" y="105" width="39" height="273" rx="19.5" />
        <rect x="283" y="157" width="37" height="178" rx="18.5" />
        <rect x="338" y="192" width="34" height="109" rx="17" />
        <rect x="388" y="212" width="34" height="68" rx="17" />
      </g>
    </svg>
  );
}

export function Wave() {
  return (
    <svg width="20" height="14" viewBox="0 0 28 20" aria-hidden="true">
      <rect x="1" y="7" width="3" height="6" rx="1.5" fill="url(#wg)" />
      <rect x="5" y="5" width="3" height="10" rx="1.5" fill="url(#wg)" />
      <rect x="9" y="3" width="3" height="14" rx="1.5" fill="url(#wg)" />
      <rect x="13" y="0" width="3" height="20" rx="1.5" fill="url(#wg)" />
      <rect x="17" y="3" width="3" height="14" rx="1.5" fill="url(#wg)" />
      <rect x="21" y="5" width="3" height="10" rx="1.5" fill="url(#wg)" />
      <rect x="25" y="7" width="3" height="6" rx="1.5" fill="url(#wg)" />
    </svg>
  );
}

function Stroke({ size, children }: { size: number; children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}

export const ChevronDown = ({ size = 16 }: { size?: number }) => (
  <Stroke size={size}>
    <path d="M6 9l6 6 6-6" />
  </Stroke>
);
export const ChevronUp = ({ size = 18 }: { size?: number }) => (
  <Stroke size={size}>
    <path d="M6 15l6-6 6 6" />
  </Stroke>
);
export const ChevronRight = ({ size = 18 }: { size?: number }) => (
  <Stroke size={size}>
    <path d="M9 6l6 6-6 6" />
  </Stroke>
);
export const ArrowLeft = ({ size = 18 }: { size?: number }) => (
  <Stroke size={size}>
    <path d="M19 12H5M11 6l-6 6 6 6" />
  </Stroke>
);
export const Plus = ({ size = 18 }: { size?: number }) => (
  <Stroke size={size}>
    <path d="M12 5v14M5 12h14" />
  </Stroke>
);
export const External = ({ size = 14 }: { size?: number }) => (
  <Stroke size={size}>
    <path d="M14 4h6v6M20 4l-9 9M10 6H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4" />
  </Stroke>
);
export const Lock = ({ size = 14 }: { size?: number }) => (
  <Stroke size={size}>
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Stroke>
);
export const Copy = ({ size = 18 }: { size?: number }) => (
  <Stroke size={size}>
    <rect x="9" y="9" width="11" height="11" rx="2" />
    <path d="M5 15V6a2 2 0 0 1 2-2h9" />
  </Stroke>
);

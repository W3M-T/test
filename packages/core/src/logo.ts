import { accentGradient } from './brand';

/**
 * The Poddn mark: a white "P" whose bowl holds a seven-bar voice waveform in the brand
 * gradient. Vector rebuild of the supplied logo (docs/brand/poddn-logo-source.png); every
 * surface — web header, favicons, app icons, OG images, mobile assets — renders from here.
 */
export const LOGO = {
  /** Mark bounds (viewBox units). Taller than wide: width ≈ 0.8 × height. */
  width: 520.3,
  height: 649,
  /** The white "P". */
  letter: 'M0 0H328.1A246.2 246.2 0 0 1 325.4 481H112V649H0V236H49V396H316.8A160.2 160.2 0 0 0 319.9 86H0Z',
  /** Waveform bars, left to right (rounded ends: rx = w / 2). */
  bars: [
    { x: 65, y: 212, w: 34, h: 68 },
    { x: 115, y: 192, w: 36, h: 109 },
    { x: 169, y: 157, w: 37, h: 178 },
    { x: 225, y: 105, w: 39, h: 273 },
    { x: 283, y: 157, w: 37, h: 178 },
    { x: 338, y: 192, w: 34, h: 109 },
    { x: 388, y: 212, w: 34, h: 68 },
  ],
  /** Vertical gradient shared by all bars (userSpaceOnUse, viewBox units). */
  gradient: { y1: 105, y2: 377, from: accentGradient[0], to: accentGradient[1] },
} as const;

export type LogoSvgOptions = {
  /** Square canvas size in px; omit for a tight mark-only SVG. */
  canvas?: number;
  /** Mark height as a fraction of the canvas (default 0.6). */
  scale?: number;
  /** Canvas fill; omit for transparent. */
  background?: string;
  /** Corner radius of the canvas fill, in px. */
  radius?: number;
  /** Colour of the "P" (default white). */
  letterColor?: string;
  /** Gradient id — make it unique when several marks share a document. */
  id?: string;
};

/** Standalone SVG markup for the mark, optionally centred on a square canvas. */
export function logoSvg(opts: LogoSvgOptions = {}): string {
  const { canvas, scale = 0.6, background, radius = 0, letterColor = '#FFFFFF', id = 'poddn-logo-g' } = opts;
  const g = LOGO.gradient;
  const mark =
    `<defs><linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${g.y1}" x2="0" y2="${g.y2}">` +
    `<stop offset="0" stop-color="${g.from}"/><stop offset="1" stop-color="${g.to}"/></linearGradient></defs>` +
    `<path fill="${letterColor}" d="${LOGO.letter}"/>` +
    `<g fill="url(#${id})">${LOGO.bars.map((b) => `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${b.w / 2}"/>`).join('')}</g>`;
  if (!canvas) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${LOGO.width} ${LOGO.height}">${mark}</svg>`;
  }
  const k = (canvas * scale) / LOGO.height;
  const tx = (canvas - LOGO.width * k) / 2;
  const ty = (canvas - LOGO.height * k) / 2;
  const bg = background ? `<rect width="${canvas}" height="${canvas}" rx="${radius}" fill="${background}"/>` : '';
  const r = (n: number) => Math.round(n * 1e5) / 1e5;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas}" height="${canvas}" viewBox="0 0 ${canvas} ${canvas}">` +
    `${bg}<g transform="translate(${r(tx)} ${r(ty)}) scale(${r(k)})">${mark}</g></svg>`
  );
}

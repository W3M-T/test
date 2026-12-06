/**
 * The still frame behind a pod's share video, drawn with Satori (layout + text wrapping) and
 * rasterised with resvg. Two versions are rendered — waveform bars grey ("base") and in the
 * brand gradient ("played") — and ffmpeg wipes from one to the other as the audio plays.
 */
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Resvg } from '@resvg/resvg-js';
import { accentGradient, BRAND, brandHue, LOGO, logoSvg } from '@poddn/core';
import satori from 'satori';

/** The frame is laid out at 1080x1920… */
export const VIDEO_WIDTH = 1080;
export const VIDEO_HEIGHT = 1920;
/** …and output at 720x1280 (HD; what Reels/TikTok show anyway), which renders ~2.5x faster. */
export const OUTPUT_WIDTH = 720;
export const OUTPUT_HEIGHT = 1280;
export const OUTPUT_SCALE = OUTPUT_WIDTH / VIDEO_WIDTH;

/**
 * Where things sit on the 1080x1920 layout (px). Kept clear of the top/bottom bands TikTok/Reels
 * cover. Waveform numbers are multiples of 3, so they stay whole and even at 720x1280.
 */
export const LAYOUT = {
  padX: 84,
  wave: { x: 84, y: 1008, w: 912, h: 168, bars: 48 },
  captionTop: 1250,
  captionSize: 72,
} as const;

export interface FrameInput {
  title: string;
  /** "@maya.talks" or "Anonymous". */
  who: string;
  /** Category name, e.g. "Venting". */
  category: string | null;
  /** Category hue (0–360) for the glow and chip. */
  hue: number | null;
  /** "0:48" */
  duration: string;
  /** Normalised peaks 0–1 (any length; resampled). */
  waveform: readonly number[];
}

export interface Frames {
  base: Buffer;
  played: Buffer;
}

const FONT_FILES = [
  { weight: 600 as const, file: 'PlusJakartaSans_600SemiBold.ttf' },
  { weight: 700 as const, file: 'PlusJakartaSans_700Bold.ttf' },
  { weight: 800 as const, file: 'PlusJakartaSans_800ExtraBold.ttf' },
];

/** The bundled fonts folder (assets/fonts next to dist/ in the image, or in the repo). */
export function fontsDir(): string {
  const candidates = [
    process.env.VIDEO_FONTS_DIR,
    fileURLToPath(new URL('../assets/fonts/', import.meta.url)), // dist/index.js → assets/fonts
    fileURLToPath(new URL('../../assets/fonts/', import.meta.url)), // src/video/*.ts → assets/fonts
  ].filter((d): d is string => !!d);
  const dir = candidates.find((d) => existsSync(`${d.replace(/\/$/, '')}/${FONT_FILES[0]!.file}`));
  if (!dir) throw new Error(`video fonts not found (looked in ${candidates.join(', ')})`);
  return dir.replace(/\/$/, '');
}

let fontCache: { name: string; data: Buffer; weight: 600 | 700 | 800; style: 'normal' }[] | null = null;
function fonts() {
  if (!fontCache) {
    const dir = fontsDir();
    fontCache = FONT_FILES.map((f) => ({ name: 'Jakarta', data: readFileSync(`${dir}/${f.file}`), weight: f.weight, style: 'normal' as const }));
  }
  return fontCache;
}

/** Resample peaks to `n` bars (max of each bucket), with a visible floor. */
export function resampleBars(peaks: readonly number[], n: number): number[] {
  if (!peaks.length) return Array.from({ length: n }, (_, i) => 0.25 + 0.35 * Math.abs(Math.sin(i * 0.7)));
  return Array.from({ length: n }, (_, i) => {
    const a = Math.floor((i * peaks.length) / n);
    const b = Math.max(a + 1, Math.floor(((i + 1) * peaks.length) / n));
    let m = 0;
    for (let j = a; j < b && j < peaks.length; j++) m = Math.max(m, peaks[j] ?? 0);
    return Math.min(1, Math.max(0.08, m));
  });
}

/** Characters Plus Jakarta Sans can't draw (emoji, most non-Latin scripts) are dropped from the title. */
export function drawableTitle(title: string): string {
  return title
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

type Node = { type: string; props: Record<string, unknown> & { children?: unknown } };
const h = (type: string, style: Record<string, unknown>, ...children: unknown[]): Node => ({
  type,
  props: { style, children: children.length === 1 ? children[0] : children },
});

function tree(input: FrameInput, played: boolean): Node {
  const hue = input.hue ?? brandHue;
  const { wave } = LAYOUT;
  const bars = resampleBars(input.waveform, wave.bars);
  const gap = 8;
  const barW = (wave.w - gap * (wave.bars - 1)) / wave.bars;
  const logoH = 64;
  const logoW = Math.round((logoH * LOGO.width) / LOGO.height);
  const title = drawableTitle(input.title) || 'A pod on Poddn';
  const titleSize = title.length > 90 ? 62 : title.length > 50 ? 72 : 84;

  return h(
    'div',
    {
      width: VIDEO_WIDTH,
      height: VIDEO_HEIGHT,
      display: 'flex',
      flexDirection: 'column',
      position: 'relative',
      color: '#fff',
      fontFamily: 'Jakarta',
      backgroundColor: '#050505',
      backgroundImage: `radial-gradient(circle at 18% 12%, hsla(${hue}, 90%, 55%, 0.34), transparent 52%), radial-gradient(circle at 85% 80%, hsla(${brandHue}, 90%, 50%, 0.22), transparent 55%)`,
    },
    // Brand
    h(
      'div',
      { position: 'absolute', left: LAYOUT.padX, top: 250, display: 'flex', alignItems: 'center', gap: 20 },
      { type: 'img', props: { src: `data:image/svg+xml;base64,${Buffer.from(logoSvg()).toString('base64')}`, width: logoW, height: logoH } },
      h('div', { fontSize: 50, fontWeight: 800, letterSpacing: -1 }, BRAND.name),
    ),
    // Who + category
    h(
      'div',
      { position: 'absolute', left: LAYOUT.padX, right: LAYOUT.padX, top: 450, display: 'flex', alignItems: 'center', gap: 18, fontSize: 38, fontWeight: 700 },
      ...(input.category
        ? [h('div', { display: 'flex', padding: '10px 26px', borderRadius: 999, background: `hsla(${hue}, 85%, 55%, 0.22)`, border: `2px solid hsla(${hue}, 90%, 65%, 0.55)`, color: `hsl(${hue}, 95%, 82%)` }, input.category)]
        : []),
      h('div', { display: 'flex', color: 'rgba(255,255,255,0.78)' }, `${input.who} · ${input.duration}`),
    ),
    // Title
    h(
      'div',
      { position: 'absolute', left: LAYOUT.padX, right: LAYOUT.padX, top: 560, height: 400, display: 'flex', alignItems: 'flex-start' },
      h('div', { display: 'block', fontSize: titleSize, fontWeight: 800, lineHeight: 1.12, letterSpacing: -1.5, lineClamp: 4 }, `“${title}”`),
    ),
    // Waveform
    h(
      'div',
      { position: 'absolute', left: wave.x, top: wave.y, width: wave.w, height: wave.h, display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
      ...bars.map((p) =>
        h('div', {
          width: barW,
          height: Math.max(14, Math.round(p * wave.h)),
          borderRadius: barW / 2,
          backgroundColor: played ? undefined : 'rgba(255,255,255,0.26)',
          backgroundImage: played ? `linear-gradient(180deg, ${accentGradient[0]}, ${accentGradient[1]})` : undefined,
        }),
      ),
    ),
    // Footer
    h(
      'div',
      { position: 'absolute', left: LAYOUT.padX, right: LAYOUT.padX, top: 1640, display: 'flex', justifyContent: 'center', fontSize: 36, fontWeight: 600, color: 'rgba(255,255,255,0.62)' },
      'Hear more parents on poddn.com',
    ),
  );
}

async function renderPng(input: FrameInput, played: boolean): Promise<Buffer> {
  const svg = await satori(tree(input, played) as never, { width: VIDEO_WIDTH, height: VIDEO_HEIGHT, fonts: fonts() });
  return Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: OUTPUT_WIDTH }, font: { loadSystemFonts: false } }).render().asPng());
}

export async function renderFrames(input: FrameInput): Promise<Frames> {
  const [base, played] = await Promise.all([renderPng(input, false), renderPng(input, true)]);
  return { base, played };
}

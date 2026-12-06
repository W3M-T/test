/**
 * Brand + design tokens shared by every surface (mobile, web, VR, Alexa cards).
 * The product name lives here; every surface reads it from BRAND.
 */
export const BRAND = {
  name: 'Poddn',
  tagline: 'Now you’re Poddn.',
  /** One-line description of what Poddn is (homepage eyebrow, store listings). */
  descriptor: 'The voice network for every kind of parent',
  shortPitch: 'Parents talking it out. Press record and say what’s on your mind.',
  scheme: 'poddn',
  webHost: 'poddn.com',
} as const;

export const colors = {
  /** Black glass: near-black base, neutral frosted surfaces. */
  bg: '#050505',
  bgRaised: '#0C0C0E',
  surface: '#131316',
  surfaceHigh: '#1B1B1F',
  border: 'rgba(255,255,255,0.10)',
  glass: 'rgba(255,255,255,0.06)',
  glassStrong: 'rgba(255,255,255,0.10)',
  glassBorder: 'rgba(255,255,255,0.13)',
  text: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.76)',
  textTertiary: 'rgba(255,255,255,0.58)',
  /** Accents follow the logo's waveform: cyan (#11E8F9) to blue (#0094F2). */
  accent: '#08BEF5',
  accentSoft: '#11E8F9',
  accentDeep: '#0094F2',
  /** Text/icons on an accent fill. White fails contrast on cyan (1.5:1); this is ≥5.8:1 across the gradient. */
  onAccent: '#00131F',
  success: '#3DDC97',
  warning: '#FFC145',
  danger: '#FF4D4F',
  verified: '#FF8A3D',
} as const;

/** Primary CTA gradient (Follow button, record ring, mic tab) — the logo's bar gradient. */
export const accentGradient = ['#11E8F9', '#0094F2'] as const;

/** Hue of the brand glow (aurora, fallback topic tint) — between the logo's cyan and blue. */
export const brandHue = 198;

export const radii = { xs: 6, sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;
export const spacing = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;

export const fontFamily = {
  /** Plus Jakarta Sans everywhere; platform fallbacks are handled per client. */
  regular: 'PlusJakartaSans_400Regular',
  medium: 'PlusJakartaSans_500Medium',
  semibold: 'PlusJakartaSans_600SemiBold',
  bold: 'PlusJakartaSans_700Bold',
  extrabold: 'PlusJakartaSans_800ExtraBold',
} as const;

export const motion = {
  /** Spring used for page snaps and sheet presentations. */
  spring: { damping: 22, stiffness: 220, mass: 0.9 },
  fast: 140,
  base: 220,
  slow: 420,
} as const;

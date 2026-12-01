/**
 * Brand + design tokens shared by every surface (mobile, web, VR, Alexa cards).
 * The product name lives here; every surface reads it from BRAND.
 */
export const BRAND = {
  name: 'Poddn',
  tagline: 'Everybody has a mic. Everybody has an audience.',
  shortPitch: 'A feed of people talking. Press record and say what you think.',
  scheme: 'poddn',
  webHost: 'poddn.app',
} as const;

export const colors = {
  /** Deep indigo night, matched to the reference designs. */
  bg: '#0D0623',
  bgRaised: '#150B33',
  surface: '#1C1140',
  surfaceHigh: '#261955',
  border: 'rgba(255,255,255,0.10)',
  glass: 'rgba(255,255,255,0.08)',
  glassStrong: 'rgba(255,255,255,0.14)',
  glassBorder: 'rgba(255,255,255,0.16)',
  text: '#FFFFFF',
  textSecondary: 'rgba(255,255,255,0.68)',
  textTertiary: 'rgba(255,255,255,0.44)',
  accent: '#FF2D6F',
  accentSoft: '#FF6A8D',
  accentDeep: '#E5175A',
  success: '#3DDC97',
  warning: '#FFC145',
  danger: '#FF4D4F',
  verified: '#FF8A3D',
} as const;

/** Primary CTA gradient (Follow button, record ring, mic tab). */
export const accentGradient = ['#FF7A8F', '#FF2D6F'] as const;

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

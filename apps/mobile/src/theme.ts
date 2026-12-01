import { accentGradient, colors, fontFamily, radii, spacing } from '@poddn/core';
import { Platform, type TextStyle } from 'react-native';

export { accentGradient, colors, radii, spacing };

/** Font families resolve to Plus Jakarta Sans once loaded (see app/_layout.tsx). */
export const fonts = fontFamily;

export const type = {
  hero: { fontFamily: fonts.extrabold, fontSize: 30, lineHeight: 36, color: colors.text, letterSpacing: -0.6 },
  title: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 28, color: colors.text, letterSpacing: -0.3 },
  quote: { fontFamily: fonts.bold, fontSize: 21, lineHeight: 28, color: colors.text, letterSpacing: -0.2 },
  heading: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 22, color: colors.text },
  body: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.text },
  bodyDim: { fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, color: colors.textSecondary },
  caption: { fontFamily: fonts.semibold, fontSize: 13, lineHeight: 17, color: colors.textSecondary },
  micro: { fontFamily: fonts.semibold, fontSize: 11, lineHeight: 14, color: colors.textTertiary, letterSpacing: 0.3 },
  mono: { fontFamily: Platform.select({ ios: 'Menlo', android: 'monospace', default: 'monospace' }), fontSize: 15, color: colors.text },
} satisfies Record<string, TextStyle>;

/** Height of the floating glass tab bar (without the bottom safe-area inset). */
export const TAB_BAR_HEIGHT = 64;

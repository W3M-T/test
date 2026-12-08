/**
 * Store screenshots only (scripts/store-screenshots.cjs): the web build reports no safe area, so a
 * screenshot build sets EXPO_PUBLIC_STORE_INSETS="top,bottom" to lay the app out as on a phone,
 * under its status bar and above its home indicator. The variable is inlined at build time and
 * never set for the app, so everywhere else this renders its children as they are.
 */
import type { ReactNode } from 'react';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

const raw = process.env.EXPO_PUBLIC_STORE_INSETS;
const parsed = raw ? raw.split(',').map((n: string) => Number(n)) : null;
const insets = parsed && parsed.length === 2 && parsed.every((n: number) => Number.isFinite(n) && n >= 0)
  ? { top: parsed[0]!, bottom: parsed[1]!, left: 0, right: 0 }
  : null;

export function StoreShotInsets({ children }: { children: ReactNode }) {
  if (!insets) return <>{children}</>;
  return <SafeAreaInsetsContext.Provider value={insets}>{children}</SafeAreaInsetsContext.Provider>;
}

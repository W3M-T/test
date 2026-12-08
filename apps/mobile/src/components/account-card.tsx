/**
 * The website's account pages (/settings, /login, /link, /account/*): the aurora behind one
 * glass card with a small coloured heading and a big title. Every settings and account screen
 * in the app uses this, plus the website's settings rows and switches below.
 */
import { LinearGradient } from 'expo-linear-gradient';
import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View, type StyleProp, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Aurora } from '@/components/ui/aurora';
import { Glass } from '@/components/ui/glass';
import type { IconName } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { accentGradient, colors, fonts } from '@/theme';

export function AccountScreen({
  eyebrow, title, danger, back = true, backIcon, center = false, hue, children,
}: {
  eyebrow: string;
  title: string;
  /** The delete-account card: a red edge on a red-tinted sky. */
  danger?: boolean;
  back?: boolean;
  /** `close` for screens opened as a modal (sign-in). */
  backIcon?: IconName;
  /** The sky's colour; defaults to the brand's (red when `danger`). */
  hue?: number;
  /** Centre the card in the screen (short pages, like the website's sign-in). */
  center?: boolean;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Aurora topic={null} active={false} hue={danger ? 0 : hue} />
      {back ? <ScreenHeader backIcon={backIcon} /> : <View style={{ height: insets.top + 12 }} />}
      <ScrollView
        contentContainerStyle={[styles.scroll, center && styles.scrollCenter, { paddingBottom: insets.bottom + 32 }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Glass style={[styles.card, danger && styles.danger]} intensity={40}>
          <Text style={styles.eyebrow}>{eyebrow}</Text>
          <Text style={styles.h1} accessibilityRole="header">{title}</Text>
          {children}
        </Glass>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Muted({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.muted, style]}>{children}</Text>;
}

export function Faint({ children, style }: { children: ReactNode; style?: StyleProp<TextStyle> }) {
  return <Text style={[styles.faint, style]}>{children}</Text>;
}

export function Notice({ children, tone }: { children: ReactNode; tone?: 'ok' | 'err' }) {
  return (
    <View style={[styles.notice, tone === 'ok' && styles.noticeOk, tone === 'err' && styles.noticeErr]} accessibilityRole={tone === 'err' ? 'alert' : undefined}>
      <Text style={[styles.noticeText, tone === 'ok' && { color: '#c9f7e3' }, tone === 'err' && { color: '#ffd0d0' }]}>{children}</Text>
    </View>
  );
}

/** The website's pill buttons: `primary` is the gradient, `glass` the frosted one, `danger` solid red. */
export function Button({ title, onPress, kind = 'primary', small, disabled, style }: {
  title: string; onPress: () => void; kind?: 'primary' | 'glass' | 'danger'; small?: boolean; disabled?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const label = <Text style={[styles.btnText, small && styles.btnTextSm, kind === 'primary' && { color: colors.onAccent }]} numberOfLines={1}>{title}</Text>;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [disabled && { opacity: 0.45 }, pressed && { transform: [{ scale: 0.97 }] }, style]}>
      {kind === 'primary' ? (
        <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={[styles.btn, small && styles.btnSm]}>{label}</LinearGradient>
      ) : (
        <View style={[styles.btn, small && styles.btnSm, kind === 'danger' ? styles.btnDanger : styles.btnGlass]}>{label}</View>
      )}
    </Pressable>
  );
}

export function SettingsSection({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <View accessibilityLabel={title}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <View style={styles.list}>{children}</View>
      {!!note && <Text style={styles.sectionNote}>{note}</Text>}
    </View>
  );
}

export function SettingsRow({ title, sub, children, onPress, danger, chevron = !!onPress, first, stack }: {
  title: ReactNode;
  sub?: ReactNode;
  children?: ReactNode;
  onPress?: () => void;
  danger?: boolean;
  chevron?: boolean;
  /** No divider above (the first row of a list). */
  first?: boolean;
  /** Let what's on the right wrap under the text when it doesn't fit (the speed picker). */
  stack?: boolean;
}) {
  const body = (
    <>
      <View style={[styles.rowText, stack && { flexBasis: 'auto', flexGrow: 1 }]}>
        <Text style={[styles.rowTitle, danger && styles.rowDanger]}>{title}</Text>
        {!!sub && <Text style={styles.rowSub}>{sub}</Text>}
      </View>
      {children}
      {chevron && <Text style={styles.chevron}>›</Text>}
    </>
  );
  const style = [styles.row, !first && styles.rowDivider, stack && { flexWrap: 'wrap' as const }];
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [...style, pressed && { backgroundColor: 'rgba(255,255,255,0.05)' }]}>{body}</Pressable>
  ) : (
    <View style={style}>{body}</View>
  );
}

export function SettingsToggle({ title, sub, value, onChange, disabled, first }: {
  title: string; sub?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; first?: boolean;
}) {
  return (
    <SettingsRow title={title} sub={sub} first={first}>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        trackColor={{ true: colors.accent, false: 'rgba(255,255,255,0.2)' }}
        thumbColor="#fff"
        accessibilityLabel={title}
      />
    </SettingsRow>
  );
}

export const accountStyles = StyleSheet.create({
  label: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
  input: {
    height: 52, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 16, color: colors.text, fontFamily: fonts.medium, fontSize: 16,
  },
  field: { gap: 8 },
  link: { color: colors.accentSoft, fontFamily: fonts.semibold, fontSize: 14 },
});

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 8 },
  scrollCenter: { justifyContent: 'center' },
  card: { borderRadius: 28, paddingVertical: 28, paddingHorizontal: 22, gap: 16, width: '100%', maxWidth: 520, alignSelf: 'center' },
  danger: { borderColor: 'rgba(255,77,79,0.45)' },
  eyebrow: { color: colors.accentSoft, fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.7, textTransform: 'uppercase' },
  h1: { color: colors.text, fontFamily: fonts.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.84 },
  muted: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 16, lineHeight: 24 },
  faint: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 20 },
  notice: { paddingVertical: 14, paddingHorizontal: 16, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)' },
  noticeOk: { borderColor: 'rgba(61,220,151,0.4)', backgroundColor: 'rgba(61,220,151,0.1)' },
  noticeErr: { borderColor: 'rgba(255,77,79,0.4)', backgroundColor: 'rgba(255,77,79,0.1)' },
  noticeText: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  btn: { height: 48, borderRadius: 999, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center' },
  btnSm: { height: 34, paddingHorizontal: 14 },
  btnDanger: { backgroundColor: '#ff4d4f' },
  btnGlass: { backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder },
  btnText: { color: colors.text, fontFamily: fonts.bold, fontSize: 15, letterSpacing: -0.15 },
  btnTextSm: { fontSize: 13 },
  sectionTitle: { color: colors.textTertiary, fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.4, textTransform: 'uppercase', marginBottom: 8 },
  sectionNote: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19, marginTop: 8, marginHorizontal: 2 },
  list: { borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)', overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14, minHeight: 52 },
  rowDivider: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.07)' },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  rowTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
  rowDanger: { color: '#ff8a8c' },
  rowSub: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  chevron: { color: colors.textTertiary, fontSize: 22, lineHeight: 24 },
});

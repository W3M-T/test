/**
 * Action sheets from anywhere: `useActionSheet()({...})`. iOS uses the system action sheet (it
 * presents over formSheet screens); Android and web get a glass sheet (Android's Alert caps at
 * three buttons, and web has none).
 */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { ActionSheetIOS, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut, SlideInDown, SlideOutDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { haptic } from '@/lib/feedback';
import { colors, fonts } from '@/theme';

export interface SheetOption {
  label: string;
  icon?: IconName;
  destructive?: boolean;
  onPress: () => void;
}

interface SheetRequest {
  title?: string;
  message?: string;
  options: SheetOption[];
}

const Ctx = createContext<((req: SheetRequest) => void) | null>(null);

export function ActionSheetProvider({ children }: { children: ReactNode }) {
  const [req, setReq] = useState<SheetRequest | null>(null);
  const insets = useSafeAreaInsets();
  const show = useCallback((r: SheetRequest) => {
    haptic('light');
    if (Platform.OS === 'ios') {
      // The system sheet presents from the topmost view controller, so it also works over native
      // formSheet screens (comments, report), where a root <Modal> can fail to appear.
      const labels = [...r.options.map((o) => o.label), 'Cancel'];
      const destructive = r.options.flatMap((o, i) => (o.destructive ? [i] : []));
      ActionSheetIOS.showActionSheetWithOptions(
        {
          title: r.title, message: r.message, options: labels, cancelButtonIndex: labels.length - 1,
          destructiveButtonIndex: destructive.length ? destructive : undefined, userInterfaceStyle: 'dark',
        },
        (i) => {
          const o = r.options[i];
          // Let the sheet finish dismissing before opening another screen or sheet.
          if (o) setTimeout(o.onPress, 180);
        },
      );
      return;
    }
    setReq(r);
  }, []);
  const close = () => setReq(null);
  const value = useMemo(() => show, [show]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <Modal visible={!!req} transparent animationType="none" onRequestClose={close} statusBarTranslucent>
        {req && (
          <View style={styles.root}>
            <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(150)} style={StyleSheet.absoluteFill}>
              <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={close} accessibilityLabel="Dismiss" />
            </Animated.View>
            <Animated.View entering={SlideInDown.springify().damping(20)} exiting={SlideOutDown.duration(180)} style={[styles.sheetWrap, { paddingBottom: insets.bottom + 10 }]}>
              <Glass style={styles.sheet} intensity={70} strong>
                {(req.title || req.message) && (
                  <View style={styles.header}>
                    {!!req.title && <Text style={styles.title}>{req.title}</Text>}
                    {!!req.message && <Text style={styles.message}>{req.message}</Text>}
                  </View>
                )}
                {req.options.map((o, i) => (
                  <Pressable
                    key={o.label}
                    onPress={() => {
                      close();
                      // Let the sheet close before opening another screen or sheet.
                      setTimeout(o.onPress, 180);
                    }}
                    style={({ pressed }) => [styles.option, i > 0 && styles.divider, pressed && styles.pressed]}
                    accessibilityRole="button"
                  >
                    {o.icon && <Icon name={o.icon} size={20} color={o.destructive ? colors.danger : colors.text} />}
                    <Text style={[styles.optionText, o.destructive && { color: colors.danger }]}>{o.label}</Text>
                  </Pressable>
                ))}
              </Glass>
              <Pressable onPress={close} accessibilityRole="button">
                <Glass style={styles.cancel} intensity={70} strong>
                  <Text style={styles.cancelText}>Cancel</Text>
                </Glass>
              </Pressable>
            </Animated.View>
          </View>
        )}
      </Modal>
    </Ctx.Provider>
  );
}

export function useActionSheet() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useActionSheet outside ActionSheetProvider');
  return ctx;
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(0,0,0,0.6)' },
  sheetWrap: { paddingHorizontal: 10, gap: 8 },
  sheet: { borderRadius: 22 },
  header: { paddingHorizontal: 18, paddingTop: 16, paddingBottom: 10, gap: 4, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 15, textAlign: 'center' },
  message: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13, textAlign: 'center', lineHeight: 18 },
  option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingVertical: 16, paddingHorizontal: 18 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: 'rgba(255,255,255,0.06)' },
  optionText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 16 },
  cancel: { borderRadius: 22, paddingVertical: 16, alignItems: 'center' },
  cancelText: { color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
});

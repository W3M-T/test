/**
 * The website's account menu (the avatar at the top right of Listen), with the app's extra
 * places in it: notifications, search and hands-free mode.
 */
import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Linking, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUnread } from '@/hooks/use-unread';
import { getApi } from '@/lib/api';
import { config } from '@/lib/config';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { accentGradient, colors, fonts } from '@/theme';

export function AccountMenu() {
  const { profile, signOut } = useSession();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const unread = useUnread();
  const [open, setOpen] = useState(false);
  const wwtb = useQuery({ queryKey: ['wwtb-member', profile?.id], queryFn: () => getApi().isWwtbMember(), enabled: !!profile, staleTime: 10 * 60_000 });

  if (!profile) {
    return (
      <Pressable onPress={() => router.push('/sign-in')} style={styles.login} accessibilityRole="button">
        <Text style={styles.loginText}>Log in</Text>
      </Pressable>
    );
  }

  const go = (href: Href) => {
    setOpen(false);
    router.navigate(href);
  };
  const items: { label: string; onPress: () => void; badge?: number }[] = [
    { label: 'Your profile', onPress: () => go('/me') },
    { label: 'Notifications', onPress: () => go('/inbox'), badge: unread },
    { label: 'Search', onPress: () => go('/discover') },
    { label: 'Hands-free mode', onPress: () => go('/hands-free') },
    { label: 'Settings', onPress: () => go('/settings') },
    ...(wwtb.data === true
      ? [{ label: 'WWTB dashboard', onPress: () => { setOpen(false); void Linking.openURL(config.wwtbUrl).catch(() => toast('Couldn’t open WWTB.', 'error')); } }]
      : []),
    { label: 'Log out', onPress: () => { setOpen(false); void signOut(); } },
  ];

  return (
    <>
      <Pressable onPress={() => setOpen(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Account menu for @${profile.handle}`}>
        <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={styles.avatar}>
          <Text style={styles.avatarText}>{profile.handle.charAt(0).toUpperCase()}</Text>
        </LinearGradient>
        {unread > 0 && <View style={styles.badge} />}
      </Pressable>
      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityLabel="Close menu" />
        <View style={[styles.dropdown, { top: insets.top + 12 + 38 + 10 }]} accessibilityRole="menu">
          {items.map((item) => (
            <Pressable
              key={item.label}
              onPress={item.onPress}
              accessibilityRole="menuitem"
              style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
            >
              <Text style={styles.itemText}>{item.label}</Text>
              {!!item.badge && <Text style={styles.count}>{item.badge}</Text>}
            </Pressable>
          ))}
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  login: {
    height: 34, paddingHorizontal: 14, borderRadius: 999, justifyContent: 'center',
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
  },
  loginText: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  avatar: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: colors.onAccent, fontFamily: fonts.extrabold, fontSize: 13 },
  badge: { position: 'absolute', top: -1, right: -1, width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.bg },
  dropdown: {
    position: 'absolute', right: 14, minWidth: 210, padding: 8, borderRadius: 18,
    backgroundColor: colors.bgRaised, borderWidth: 1, borderColor: colors.glassBorder,
    shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 24, shadowOffset: { width: 0, height: 18 }, elevation: 16,
  },
  item: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10 },
  itemPressed: { backgroundColor: 'rgba(255,255,255,0.08)' },
  itemText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 14 },
  count: { color: colors.onAccent, backgroundColor: colors.accent, overflow: 'hidden', borderRadius: 9, minWidth: 18, paddingHorizontal: 5, textAlign: 'center', fontFamily: fonts.bold, fontSize: 11, lineHeight: 18 },
});

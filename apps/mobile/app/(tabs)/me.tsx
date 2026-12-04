import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProfileView } from '@/components/profile-view';
import { Aurora } from '@/components/ui/aurora';
import { EmptyState } from '@/components/ui/empty-state';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon } from '@/components/ui/icon';
import { useSession } from '@/providers/session';
import { colors, fonts } from '@/theme';

export default function Me() {
  const { profile, mode } = useSession();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  if (!profile) {
    return (
      <View style={[styles.root, styles.center]}>
        <Aurora topic={null} active={false} />
        <EmptyState icon="mic" title="Everybody has an audience" body="Sign in to post blurbs, reply with your voice, and pair your glasses or speaker." action={<GradientButton title="Sign in" onPress={() => router.push('/sign-in')} />} />
      </View>
    );
  }
  return (
    <View style={styles.root}>
      <ProfileView
        profile={profile}
        self
        header={
          <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
            <View style={{ width: 42 }} />
            <View style={styles.titleRow}>
              <Text style={styles.title}>@{profile.handle}</Text>
              {mode === 'demo' && <Text style={styles.demo}>DEMO</Text>}
            </View>
            <Pressable onPress={() => router.push('/settings')} accessibilityRole="button" accessibilityLabel="Settings" hitSlop={8}>
              <Glass style={styles.round} intensity={30}>
                <Icon name="settings" size={20} />
              </Glass>
            </Pressable>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 10 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  demo: { color: colors.warning, fontFamily: fonts.extrabold, fontSize: 10, letterSpacing: 1, borderWidth: 1, borderColor: colors.warning, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});

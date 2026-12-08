import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ProfileView } from '@/components/profile-view';
import { Aurora } from '@/components/ui/aurora';
import { EmptyState } from '@/components/ui/empty-state';
import { GradientButton } from '@/components/ui/gradient-button';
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
        <EmptyState icon="mic" title="Everybody has an audience" body="Sign in to post pods, reply with your voice, and pair your glasses or speaker." action={<GradientButton title="Sign in" onPress={() => router.push('/sign-in')} />} />
      </View>
    );
  }
  return (
    <View style={styles.root}>
      <ProfileView
        profile={profile}
        self
        withTabBar
        header={
          <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
            {mode === 'demo' && <Text style={styles.demo}>DEMO</Text>}
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: { flexDirection: 'row', justifyContent: 'center', paddingHorizontal: 12, paddingBottom: 8 },
  demo: { color: colors.warning, fontFamily: fonts.extrabold, fontSize: 10, letterSpacing: 1, borderWidth: 1, borderColor: colors.warning, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 },
});

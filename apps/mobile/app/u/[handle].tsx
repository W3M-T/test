import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { useSafety } from '@/hooks/use-safety';
import { ProfileView } from '@/components/profile-view';
import { EmptyState } from '@/components/ui/empty-state';
import { ScreenHeader } from '@/components/ui/screen-header';
import { getApi } from '@/lib/api';
import { useSession } from '@/providers/session';
import { colors } from '@/theme';

export default function UserProfile() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const { profile: me } = useSession();
  const safety = useSafety();
  const q = useQuery({ queryKey: ['profile', handle], queryFn: () => getApi().getProfile(handle) });
  return (
    <View style={styles.root}>
      {q.isLoading ? (
        <><ScreenHeader /><ActivityIndicator color={colors.accent} style={{ marginTop: 60 }} /></>
      ) : !q.data ? (
        <><ScreenHeader /><EmptyState icon="user" title="No one here" body={`We couldn’t find @${handle}.`} /></>
      ) : (
        <ProfileView
          profile={q.data}
          self={q.data.id === me?.id}
          header={
            <ScreenHeader
              title={`@${q.data.handle}`}
              right={q.data.id === me?.id ? undefined : (
                <Pressable onPress={() => safety.profileMenu(q.data!)} accessibilityRole="button" accessibilityLabel="More options" hitSlop={8}>
                  <Glass style={styles.round} intensity={30}><Icon name="more" size={20} /></Glass>
                </Pressable>
              )}
            />
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});

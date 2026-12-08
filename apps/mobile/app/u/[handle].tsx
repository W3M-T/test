import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { ProfileView } from '@/components/profile-view';
import { EmptyState } from '@/components/ui/empty-state';
import { ScreenHeader } from '@/components/ui/screen-header';
import { getApi } from '@/lib/api';
import { useSession } from '@/providers/session';
import { colors } from '@/theme';

export default function UserProfile() {
  const { handle } = useLocalSearchParams<{ handle: string }>();
  const { profile: me } = useSession();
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
          header={<ScreenHeader />}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
});

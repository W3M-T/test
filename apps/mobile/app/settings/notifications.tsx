/** Notifications on their own: the same sections Settings shows, for links straight here. */
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AccountScreen, Button, Muted } from '@/components/account-card';
import { NotificationSections } from '@/components/settings/notification-sections';
import { useSession } from '@/providers/session';

export default function NotificationSettings() {
  const router = useRouter();
  const { profile } = useSession();
  return (
    <AccountScreen eyebrow="Settings" title="Notifications">
      {profile ? (
        <View style={styles.sections}><NotificationSections /></View>
      ) : (
        <>
          <Muted>Log in to choose which replies, comments and follows reach your phone and your inbox.</Muted>
          <Button title="Log in" onPress={() => router.push('/sign-in')} />
        </>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({ sections: { gap: 22 } });

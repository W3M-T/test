/**
 * Delete account, laid out like poddn.com/account/delete: the red-edged card, what goes, and
 * "type your username". In-app deletion is App Store 5.1.1(v); content is hidden immediately
 * and fully deleted by the worker (backups roll off within 30 days).
 */
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { AccountScreen, Button, Faint, Muted, Notice, accountStyles } from '@/components/account-card';
import { getApi } from '@/lib/api';
import { downloadMyData } from '@/lib/export-data';
import { unregisterPush } from '@/lib/push';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

const GOES = [
  'Your profile, username and photo',
  'Every pod, voice reply and comment you posted (including anonymous ones)',
  'Your likes, saves, follows, listening history and settings',
  'Paired devices (Alexa, glasses, headsets) and notification tokens',
];

export default function DeleteAccount() {
  const router = useRouter();
  const toast = useToast();
  const { profile, setProfile } = useSession();
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  // Apple asks apps to tell Sign in with Apple users how to stop using it for the app (TN3194).
  const [apple, setApple] = useState(false);
  useEffect(() => {
    void getApi().signInProviders().then((p) => setApple(p.includes('apple'))).catch(() => {});
  }, []);
  if (!profile) return null;
  const matches = typed.trim().replace(/^@/, '').toLowerCase() === profile.handle.toLowerCase();

  const remove = async () => {
    setBusy(true);
    try {
      const api = getApi();
      await unregisterPush(api);
      await api.deleteAccount();
      setProfile(null);
      toast(apple ? 'Your account is being deleted. Remember to stop using Apple ID for Poddn in Settings.' : 'Your account is being deleted. Goodbye for now.', 'success');
      router.replace('/');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AccountScreen eyebrow="Account" title="Delete your Poddn account" danger>
      <Muted>Deleting your account permanently removes:</Muted>
      <View style={styles.list}>
        {GOES.map((t) => (
          <View key={t} style={styles.item}><Text style={styles.dot}>•</Text><Text style={styles.itemText}>{t}</Text></View>
        ))}
      </View>
      <Faint>
        Everything disappears from Poddn immediately. Files and records are purged within 30 days, and encrypted backups roll off
        after 30 days. Records of moderation decisions are kept for 2 years where the law requires. Want a copy first?{' '}
        <Text style={accountStyles.link} onPress={() => { toast('Preparing your data…'); downloadMyData().catch((e: Error) => toast(e.message, 'error')); }} accessibilityRole="link">
          Download your data.
        </Text>
      </Faint>
      {apple && (
        <Notice>
          You signed in with Apple. After deleting, also remove Poddn from your Apple ID: open Settings → your name →
          Sign-In & Security → Sign in with Apple → Poddn → Stop Using Apple ID.
        </Notice>
      )}
      <View style={accountStyles.field}>
        <Text style={accountStyles.label}>Type <Text style={{ color: colors.text }}>@{profile.handle}</Text> to confirm</Text>
        <TextInput
          value={typed}
          onChangeText={setTyped}
          placeholder={`@${profile.handle}`}
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          style={accountStyles.input}
          accessibilityLabel={`Type @${profile.handle} to confirm`}
        />
      </View>
      <Button kind="danger" title={busy ? 'Deleting…' : 'Permanently delete my account'} onPress={() => void remove()} disabled={!matches || busy} />
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  list: { gap: 6 },
  item: { flexDirection: 'row', gap: 8, paddingLeft: 4 },
  dot: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 15, lineHeight: 22 },
  itemText: { flex: 1, color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
});

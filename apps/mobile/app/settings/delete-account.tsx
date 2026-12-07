/**
 * In-app account deletion (App Store 5.1.1(v)). Type your username to confirm; content is
 * hidden immediately and fully deleted by the worker (backups roll off within 30 days).
 */
import { useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { ScreenHeader } from '@/components/ui/screen-header';
import { getApi } from '@/lib/api';
import { unregisterPush } from '@/lib/push';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function DeleteAccount() {
  const insets = useSafeAreaInsets();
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
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScreenHeader title="Delete account" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>This deletes @{profile.handle} for good.</Text>
        <Glass style={styles.card} intensity={30}>
          {[
            'Your pods, voice replies, comments, likes, saves and follows',
            'Your recordings, transcripts and profile photo',
            'Linked devices (Alexa, glasses, VR) and notification settings',
          ].map((t) => (
            <View key={t} style={styles.item}><Text style={styles.dot}>•</Text><Text style={styles.itemText}>{t}</Text></View>
          ))}
        </Glass>
        <Text style={styles.note}>
          Everything disappears from Poddn right away and is permanently deleted from our systems shortly after.
          Backups roll off within 30 days. Want a copy first? Use “Download your data” in Settings.
        </Text>
        {apple ? (
          <Text style={styles.note}>
            You signed in with Apple. After deleting, also remove Poddn from your Apple ID: open Settings → your name →
            Sign-In & Security → Sign in with Apple → Poddn → Stop Using Apple ID.
          </Text>
        ) : null}
        <Text style={styles.label}>Type your username to confirm</Text>
        <TextInput
          value={typed}
          onChangeText={setTyped}
          placeholder={`@${profile.handle}`}
          placeholderTextColor={colors.textTertiary}
          autoCapitalize="none"
          autoCorrect={false}
          style={styles.input}
          accessibilityLabel="Type your username to confirm"
        />
        <GradientButton title="Delete my account" size="lg" onPress={remove} disabled={!matches} loading={busy} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 18, gap: 14, paddingTop: 8 },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 20 },
  card: { borderRadius: 18, padding: 16, gap: 8 },
  item: { flexDirection: 'row', gap: 8 },
  dot: { color: colors.danger, fontFamily: fonts.bold, fontSize: 15 },
  itemText: { flex: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 },
  note: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  label: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12, textTransform: 'uppercase', letterSpacing: 0.6, marginTop: 8 },
  input: { height: 52, borderRadius: 16, paddingHorizontal: 16, backgroundColor: 'rgba(255,255,255,0.07)', color: colors.text, fontFamily: fonts.semibold, fontSize: 16, borderWidth: 1, borderColor: colors.border },
});

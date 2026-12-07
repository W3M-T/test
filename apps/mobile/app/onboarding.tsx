import { ageOn, BRAND, MIN_AGE, TAGS } from '@poddn/core';
import { track } from '@/lib/analytics';
import { HandleField, type HandleState } from '@/components/handle-field';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Aurora } from '@/components/ui/aurora';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon } from '@/components/ui/icon';
import { getApi } from '@/lib/api';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { colors, fonts, type } from '@/theme';

export default function Onboarding() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const { profile, setProfile, markOnboarded, signOut } = useSession();
  const [step, setStep] = useState(0);
  const [handle, setHandle] = useState(profile?.handle ?? '');
  const [topics, setTopics] = useState<string[]>(profile?.topics ?? []);
  const [busy, setBusy] = useState(false);
  const [month, setMonth] = useState('');
  const [day, setDay] = useState('');
  const [year, setYear] = useState('');
  const birthdate = (() => {
    const m = Number(month), d = Number(day), y = Number(year);
    if (!m || !d || year.length !== 4 || m > 12 || d > 31) return null;
    const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    const dt = new Date(`${iso}T00:00:00Z`);
    return dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d ? iso : null;
  })();
  const age = birthdate ? ageOn(birthdate) : null;
  const [handleState, setHandleState] = useState<HandleState>({ handle: '', ok: false, checking: false });
  const onHandleState = useCallback((s: HandleState) => setHandleState(s), []);
  const handleOk = handleState.ok && !handleState.checking;

  const finish = async () => {
    setBusy(true);
    try {
      const p = await getApi().completeOnboarding({ handle, display_name: handle, topics, birthdate: birthdate! });
      track('onboarded', { topics: topics.length });
      setProfile(p);
      markOnboarded();
      if (router.canGoBack()) router.back();
      else router.replace('/');
    } catch (e) {
      // Stay on this step unless the error is about an earlier one (retrying keeps the inputs).
      const err = e as Error & { code?: string };
      const msg = err.message ?? '';
      const taken = err.code === '23505' || /duplicate/i.test(msg);
      if (taken || /handle|username/i.test(msg)) setStep(1);
      else if (err.code === 'underage' || /birth|older/i.test(msg)) setStep(0);
      toast(taken ? 'That username is taken.' : msg, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.root}>
      <Aurora topic={topics[0] ?? null} />
      <ScrollView contentContainerStyle={[styles.body, { paddingTop: insets.top + 32, paddingBottom: insets.bottom + 32 }]} keyboardShouldPersistTaps="handled">
        <View style={styles.dots}>
          {[0, 1, 2, 3].map((i) => <View key={i} style={[styles.dot, i === step && styles.dotActive]} />)}
        </View>
        {step === 0 && (
          <>
            <Text style={type.hero}>When’s your birthday?</Text>
            <Text style={styles.sub}>Poddn is for people {MIN_AGE} and older. This stays private — it’s never shown on your profile.</Text>
            <View style={styles.dateRow}>
              {([['Month', 'MM', month, setMonth, 2], ['Day', 'DD', day, setDay, 2], ['Year', 'YYYY', year, setYear, 4]] as const).map(([label, ph, value, set, len]) => (
                <Glass key={label} style={[styles.dateBox, len === 4 && { flex: 1.4 }]} intensity={35}>
                  <Text style={styles.dateLabel}>{label}</Text>
                  <TextInput
                    value={value}
                    onChangeText={(t) => set(t.replace(/\D/g, '').slice(0, len))}
                    placeholder={ph}
                    placeholderTextColor={colors.textTertiary}
                    keyboardType="number-pad"
                    maxLength={len}
                    style={styles.dateInput}
                    accessibilityLabel={`Birth ${label.toLowerCase()}`}
                  />
                </Glass>
              ))}
            </View>
            {age !== null && age < MIN_AGE ? (
              <Glass style={styles.tooYoung} intensity={30}>
                <Text style={styles.tooYoungTitle}>Poddn is for people {MIN_AGE} and older</Text>
                <Text style={styles.tooYoungBody}>Thanks for your interest — come back when you’re {MIN_AGE}.</Text>
                <GradientButton title="Sign out" variant="secondary" onPress={() => signOut().then(() => router.back())} />
              </Glass>
            ) : (
              <GradientButton title="Next" size="lg" onPress={() => setStep(1)} disabled={!birthdate || age === null || age < MIN_AGE || age > 120} />
            )}
          </>
        )}
        {step === 1 && (
          <>
            <Text style={type.hero}>Pick your username</Text>
            <Text style={styles.sub}>This is how people find and mention your voice: {BRAND.webHost}/@{handle || 'you'}</Text>
            <HandleField value={handle} onChange={setHandle} current={profile?.handle} onState={onHandleState} autoFocus />
            <GradientButton title="Next" size="lg" onPress={() => setStep(2)} disabled={!handleOk} />
          </>
        )}
        {step === 2 && (
          <>
            <Text style={type.hero}>What do you want to hear about?</Text>
            <Text style={styles.sub}>Pick at least three. Your feed learns the rest from what you finish listening to.</Text>
            <View style={styles.topics}>
              {TAGS.map((t) => {
                const on = topics.includes(t.slug);
                return (
                  <Pressable
                    key={t.slug}
                    onPress={() => setTopics((prev) => (on ? prev.filter((x) => x !== t.slug) : [...prev, t.slug]))}
                    style={[styles.topic, on && { backgroundColor: `hsla(${t.hue}, 85%, 55%, 0.3)`, borderColor: `hsl(${t.hue}, 90%, 66%)` }]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                  >
                    {on && <Icon name="check" size={14} color="#fff" />}
                    <Text style={styles.topicText}>#{t.name}</Text>
                  </Pressable>
                );
              })}
            </View>
            <GradientButton title={`Next (${topics.length}/3)`} size="lg" onPress={() => setStep(3)} disabled={topics.length < 3} />
          </>
        )}
        {step === 3 && (
          <>
            <Text style={type.hero}>Built for your ears first</Text>
            <Text style={styles.sub}>Poddn works with your phone in your pocket.</Text>
            {[
              { icon: 'glasses' as const, title: 'Glasses & earbuds', body: 'Next / previous on your glasses or buds moves through voices. Say “like that” or “reply”.' },
              { icon: 'speaker' as const, title: 'Alexa', body: '“Alexa, open Poddn.” Link it in Settings → Devices.' },
              { icon: 'gamepad' as const, title: 'VR headsets', body: 'Open the web listener in your Quest browser and use the controllers.' },
              { icon: 'mic' as const, title: 'Your voice', body: 'Tap the mic and talk. 90 seconds. No camera, no script.' },
            ].map((f) => (
              <Glass key={f.title} style={styles.feature} intensity={30}>
                <Icon name={f.icon} size={24} color={colors.accentSoft} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.featureTitle}>{f.title}</Text>
                  <Text style={styles.featureBody}>{f.body}</Text>
                </View>
              </Glass>
            ))}
            <GradientButton title="Start listening" size="lg" onPress={finish} loading={busy} />
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  body: { paddingHorizontal: 22, gap: 16 },
  dots: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.2)' },
  dotActive: { width: 24, backgroundColor: colors.accent },
  sub: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22 },
  inputBox: { flexDirection: 'row', alignItems: 'center', borderRadius: 18, paddingHorizontal: 16, height: 56 },
  at: { color: colors.textTertiary, fontFamily: fonts.bold, fontSize: 18, marginRight: 2 },
  input: { flex: 1, color: colors.text, fontFamily: fonts.semibold, fontSize: 18, height: '100%' },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginVertical: 8 },
  topic: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(255,255,255,0.05)' },
  topicText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
  dateRow: { flexDirection: 'row', gap: 10, marginTop: 8 },
  dateBox: { flex: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
  dateLabel: { color: colors.textTertiary, fontFamily: fonts.bold, fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.6 },
  dateInput: { color: colors.text, fontFamily: fonts.bold, fontSize: 22, paddingVertical: 4 },
  tooYoung: { borderRadius: 18, padding: 16, gap: 8 },
  tooYoungTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  tooYoungBody: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14, marginBottom: 6 },
  feature: { flexDirection: 'row', gap: 14, borderRadius: 20, padding: 16, alignItems: 'flex-start' },
  featureTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 16 },
  featureBody: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, marginTop: 2 },
});

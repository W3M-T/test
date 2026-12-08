import { ageOn, BRAND, getTopic, MIN_AGE, TAGS } from '@poddn/core';
import { track } from '@/lib/analytics';
import { HandleField, type HandleState } from '@/components/handle-field';
import { useRouter } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AccountScreen, Button, Faint, Muted, Notice, SettingsRow, SettingsSection, accountStyles } from '@/components/account-card';
import { Icon } from '@/components/ui/icon';
import { getApi } from '@/lib/api';
import { useSession } from '@/providers/session';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function Onboarding() {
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

  const TITLES = ['When’s your birthday?', 'Pick your username', 'Who do you want to hear from?', 'Built for your ears first'];
  return (
    <AccountScreen eyebrow={`Almost there · ${step + 1} of 4`} title={TITLES[step] ?? ''} back={false} hue={topics[0] ? getTopic(topics[0])?.hue : undefined}>
      <View style={styles.dots}>
        {[0, 1, 2, 3].map((i) => <View key={i} style={[styles.dot, i === step && styles.dotActive]} />)}
      </View>
      {step === 0 && (
        <>
          <Muted>Poddn is for people {MIN_AGE} and older. This stays private — it’s never shown on your profile.</Muted>
          <View style={styles.dateRow}>
            {([['Month', 'MM', month, setMonth, 2], ['Day', 'DD', day, setDay, 2], ['Year', 'YYYY', year, setYear, 4]] as const).map(([label, ph, value, set, len]) => (
              <View key={label} style={[accountStyles.field, { flex: len === 4 ? 1.4 : 1 }]}>
                <Text style={accountStyles.label}>{label}</Text>
                <TextInput
                  value={value}
                  onChangeText={(t) => set(t.replace(/\D/g, '').slice(0, len))}
                  placeholder={ph}
                  placeholderTextColor={colors.textTertiary}
                  keyboardType="number-pad"
                  maxLength={len}
                  style={[accountStyles.input, styles.dateInput]}
                  accessibilityLabel={`Birth ${label.toLowerCase()}`}
                />
              </View>
            ))}
          </View>
          {age !== null && age < MIN_AGE ? (
            <>
              <Notice tone="err">Poddn is for people {MIN_AGE} and older. Thanks for your interest — come back when you’re {MIN_AGE}.</Notice>
              <Button kind="glass" title="Log out" onPress={() => void signOut().then(() => router.back())} />
            </>
          ) : (
            <Button title="Next" onPress={() => setStep(1)} disabled={!birthdate || age === null || age < MIN_AGE || age > 120} />
          )}
        </>
      )}
      {step === 1 && (
        <>
          <Muted>This is how people find and mention your voice: {BRAND.webHost}/@{handle || 'you'}</Muted>
          <HandleField value={handle} onChange={setHandle} current={profile?.handle} onState={onHandleState} autoFocus />
          <Button title="Next" onPress={() => setStep(2)} disabled={!handleOk} />
          <Button kind="glass" title="Back" onPress={() => setStep(0)} />
        </>
      )}
      {step === 2 && (
        <>
          <Faint>Every kind of parent is here. Pick at least three you relate to, or the ages of your kids. Your feed learns the rest from what you finish listening to.</Faint>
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
          <Button title={`Next (${Math.min(topics.length, 3)}/3)`} onPress={() => setStep(3)} disabled={topics.length < 3} />
          <Button kind="glass" title="Back" onPress={() => setStep(1)} />
        </>
      )}
      {step === 3 && (
        <>
          <Muted>Poddn works with your phone in your pocket.</Muted>
          <SettingsSection title="Ways to listen">
            {[
              { title: 'Glasses & earbuds', body: 'Next / previous on your glasses or buds moves through voices. Say “like that” or “reply”.' },
              { title: 'Alexa', body: '“Alexa, open Poddn.” Link it in Settings → Devices.' },
              { title: 'VR headsets', body: 'Open the web listener in your Quest browser and use the controllers.' },
              { title: 'Your voice', body: 'Tap the mic and talk. 90 seconds. No camera, no script.' },
            ].map((f, i) => (
              <SettingsRow key={f.title} first={i === 0} title={f.title} sub={f.body} />
            ))}
          </SettingsSection>
          <Button title={busy ? 'Saving…' : 'Start listening'} onPress={() => void finish()} disabled={busy} />
        </>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.2)' },
  dotActive: { width: 24, backgroundColor: colors.accent },
  topics: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  topic: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.05)' },
  topicText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
  dateRow: { flexDirection: 'row', gap: 10 },
  dateInput: { fontFamily: fonts.bold, fontSize: 20 },
});

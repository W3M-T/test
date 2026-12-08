import { BRAND, SUPPORT_EMAIL } from '@poddn/core';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Linking, Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { getApi } from '@/lib/api';
import { downloadMyData } from '@/lib/export-data';
import { LEGAL_PAGES, openLegal } from '@/lib/legal';
import { useToast } from '@/providers/toast';
import { config } from '@/lib/config';
import { PLAYBACK_RATES, usePlayerControls } from '@/providers/player';
import { useSession } from '@/providers/session';
import { useSettings } from '@/providers/settings';
import { colors, fonts } from '@/theme';

export default function Settings() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { settings, update } = useSettings();
  const { profile, mode, signOut } = useSession();
  const toast = useToast();
  const controls = usePlayerControls();
  // WWTB team members (and admins) get a way to their team board from the app.
  const wwtb = useQuery({ queryKey: ['wwtb-member', profile?.id], queryFn: () => getApi().isWwtbMember(), enabled: !!profile, staleTime: 10 * 60_000 });

  return (
    <View style={styles.root}>
      <ScreenHeader title="Settings" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        {wwtb.data === true && (
          <Section title="Team">
            <Link icon="users" title="WWTB dashboard" sub="Your team’s topic board, chat and rundown"
              onPress={() => void Linking.openURL(config.wwtbUrl).catch(() => toast('Couldn’t open WWTB.', 'error'))} />
          </Section>
        )}
        <Section title="Listening">
          <Toggle icon="play" title="Autoplay" sub="Start playing when you open the feed" value={settings.autoplay} onChange={(v) => update({ autoplay: v })} />
          <Row icon="gauge" title="Playback speed">
            <View style={styles.rates}>
              {PLAYBACK_RATES.map((r) => (
                <Pressable
                  key={r}
                  onPress={() => { update({ playback_rate: r }); controls.setRate(r); }}
                  style={[styles.rate, settings.playback_rate === r && styles.rateActive]}
                >
                  <Text style={[styles.rateText, settings.playback_rate === r && { color: colors.onAccent }]}>{r}×</Text>
                </Pressable>
              ))}
            </View>
          </Row>
        </Section>

        <Section title="Hands-free (glasses, earbuds, car)">
          <Toggle icon="speaker" title="Narrator" sub="Announce who’s talking before each pod" value={settings.narrator} onChange={(v) => update({ narrator: v })} />
          <Toggle icon="volume" title="Earcons" sub="Short sounds confirm likes, saves and posts" value={settings.earcons} onChange={(v) => update({ earcons: v })} />
          <Toggle icon="ear" title="Voice commands" sub="“next”, “like that”, “reply”, “play tech”…" value={settings.hands_free_voice} onChange={(v) => update({ hands_free_voice: v })} />
          <Toggle icon="glasses" title="Prefer Bluetooth mic" sub="Record with your glasses’ or earbuds’ mic when connected" value={settings.prefer_bluetooth_mic} onChange={(v) => update({ prefer_bluetooth_mic: v })} />
          <Link icon="radio" title="Open hands-free mode" onPress={() => router.push('/hands-free')} />
        </Section>

        <Section title="Notifications & privacy">
          <Link icon="bell" title="Notifications" sub="Choose what reaches your phone" onPress={() => router.push('/settings/notifications')} />
          <Link icon="block" title="Blocked" sub="People and anonymous voices you’ve blocked" onPress={() => router.push('/settings/blocked')} />
        </Section>

        <Section title="Devices">
          <Link icon="link" title="Pair Alexa, glasses or VR" sub="Enter the 6-digit code your device shows or says" onPress={() => router.push('/settings/devices')} />
        </Section>

        <Section title="Account">
          {profile ? (
            <>
              <Link icon="user" title={`@${profile.handle}`} sub="Photo, name, username, bio and interests" onPress={() => router.push('/settings/profile')} />
              <Link
                icon="send"
                title="Download your data"
                sub="Your pods, transcripts, comments and settings as a file"
                onPress={() => {
                  toast('Preparing your data…');
                  downloadMyData().catch((e: Error) => toast(e.message, 'error'));
                }}
              />
              <Link icon="logout" title="Sign out" onPress={() => signOut().then(() => router.replace('/'))} />
              <Link icon="block" title="Delete account" danger onPress={() => router.push('/settings/delete-account')} />
            </>
          ) : (
            <Link icon="user" title="Sign in" onPress={() => router.push('/sign-in')} />
          )}
        </Section>

        <Section title="About">
          <Link icon="users" title={LEGAL_PAGES.guidelines.label} onPress={() => openLegal('guidelines')} />
          <Link icon="flag" title={LEGAL_PAGES.safety.label} onPress={() => openLegal('safety')} />
          <Link icon="lock" title={LEGAL_PAGES.privacy.label} onPress={() => openLegal('privacy')} />
          <Link icon="hash" title={LEGAL_PAGES.terms.label} onPress={() => openLegal('terms')} />
          <Link icon="comment" title={LEGAL_PAGES.support.label} sub={SUPPORT_EMAIL} onPress={() => openLegal('support')} />
        </Section>

        <Text style={styles.footer}>
          {BRAND.name} 0.1.0 · {mode === 'demo' ? 'Demo mode (no backend configured)' : 'Connected'}{'\n'}
          {config.webUrl.replace(/^https?:\/\//, '')}
        </Text>
      </ScrollView>
    </View>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Glass style={styles.section} intensity={30}>{children}</Glass>
    </View>
  );
}

function Row({ icon, title, sub, children }: { icon: IconName; title: string; sub?: string; children?: ReactNode }) {
  return (
    <View style={styles.row}>
      <Icon name={icon} size={20} color={colors.textSecondary} />
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {!!sub && <Text style={styles.rowSub}>{sub}</Text>}
      </View>
      {children}
    </View>
  );
}

function Toggle({ icon, title, sub, value, onChange }: { icon: IconName; title: string; sub?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <Row icon={icon} title={title} sub={sub}>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.accent, false: 'rgba(255,255,255,0.2)' }} thumbColor="#fff" />
    </Row>
  );
}

function Link({ icon, title, sub, onPress, danger }: { icon: IconName; title: string; sub?: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button">
      <View style={styles.row}>
        <Icon name={icon} size={20} color={danger ? colors.danger : colors.textSecondary} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.rowTitle, danger && { color: colors.danger }]}>{title}</Text>
          {!!sub && <Text style={styles.rowSub}>{sub}</Text>}
        </View>
        <Icon name="chevron-right" size={18} color={colors.textTertiary} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 16, gap: 22, paddingTop: 8 },
  sectionTitle: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13, textTransform: 'uppercase', letterSpacing: 0.6, marginLeft: 4 },
  section: { borderRadius: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 13, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowTitle: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
  rowSub: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, marginTop: 2, lineHeight: 16 },
  rates: { flexDirection: 'row', gap: 4 },
  rate: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8 },
  rateActive: { backgroundColor: colors.accent },
  rateText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12 },
  footer: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, textAlign: 'center', lineHeight: 18 },
});

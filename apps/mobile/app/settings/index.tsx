/**
 * Settings, laid out like poddn.com/settings: one glass card with the website's sections and
 * rows. The app adds its own: hands-free (voice commands, the Bluetooth mic) and the version.
 */
import { BRAND, CAPTION_SIZES, SUPPORT_EMAIL, type CaptionSize } from '@poddn/core';
import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { AccountScreen, Button, Faint, SettingsRow, SettingsSection, SettingsToggle } from '@/components/account-card';
import { NotificationSections } from '@/components/settings/notification-sections';
import { getApi } from '@/lib/api';
import { config } from '@/lib/config';
import { downloadMyData } from '@/lib/export-data';
import { LEGAL_PAGES, openLegal } from '@/lib/legal';
import { runningVersion } from '@/lib/live-updates';
import { PLAYBACK_RATES, usePlayerControls } from '@/providers/player';
import { useSession } from '@/providers/session';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';
import { accentGradient, colors, fonts } from '@/theme';

export default function Settings() {
  const router = useRouter();
  const { settings, update, captionSize, setCaptionSize } = useSettings();
  const { profile, mode, signOut } = useSession();
  const toast = useToast();
  const controls = usePlayerControls();
  // WWTB team members (and admins) get a way to their team board from the app.
  const wwtb = useQuery({ queryKey: ['wwtb-member', profile?.id], queryFn: () => getApi().isWwtbMember(), enabled: !!profile, staleTime: 10 * 60_000 });

  return (
    <AccountScreen eyebrow="Account" title="Settings">
      <View style={styles.sections}>
        <SettingsSection title="Account">
          {profile ? (
            <>
              <SettingsRow first title={`@${profile.handle}`} sub="Photo, name, username, bio and interests">
                <Button small kind="glass" title="Edit profile" onPress={() => router.push('/settings/profile')} />
              </SettingsRow>
            </>
          ) : (
            <SettingsRow first title="Log in" sub="To post, reply and choose notifications" onPress={() => router.push('/sign-in')} />
          )}
        </SettingsSection>

        <SettingsSection title="Listening">
          <SettingsToggle first title="Autoplay" sub="Start playing when you open the feed" value={settings.autoplay} onChange={(v) => update({ autoplay: v })} />
          <SettingsRow title="Captions" sub="The big words on each pod. Each time you open the app, the feed starts with sound off until you tap for sound" stack>
            <View style={styles.rates} accessibilityRole="radiogroup" accessibilityLabel="Caption size">
              {CAPTION_SIZES.map((size) => {
                const on = captionSize === size;
                const text = <Text style={[styles.rateText, on && { color: colors.onAccent }]}>{CAPTION_LABEL[size]}</Text>;
                return (
                  <Pressable key={size} onPress={() => setCaptionSize(size)} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                    {on ? (
                      <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={[styles.rate, styles.rateOn]}>{text}</LinearGradient>
                    ) : (
                      <View style={styles.rate}>{text}</View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </SettingsRow>
          <SettingsRow title="Playback speed" stack>
            <View style={styles.rates} accessibilityRole="radiogroup" accessibilityLabel="Playback speed">
              {PLAYBACK_RATES.map((r) => {
                const on = settings.playback_rate === r;
                const text = <Text style={[styles.rateText, on && { color: colors.onAccent }]}>{r}×</Text>;
                return (
                  <Pressable key={r} onPress={() => { update({ playback_rate: r }); controls.setRate(r); }} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                    {on ? (
                      <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={[styles.rate, styles.rateOn]}>{text}</LinearGradient>
                    ) : (
                      <View style={styles.rate}>{text}</View>
                    )}
                  </Pressable>
                );
              })}
            </View>
          </SettingsRow>
          <SettingsToggle title="Narrator" sub="Announce who’s talking before each pod" value={settings.narrator} onChange={(v) => update({ narrator: v })} />
          <SettingsToggle title="Sound effects" sub="Short sounds confirm likes, saves and posts" value={settings.earcons} onChange={(v) => update({ earcons: v })} />
        </SettingsSection>

        <SettingsSection title="Hands-free">
          <SettingsToggle first title="Voice commands" sub="“next”, “like that”, “reply”, “play tips”…" value={settings.hands_free_voice} onChange={(v) => update({ hands_free_voice: v })} />
          <SettingsToggle title="Prefer Bluetooth mic" sub="Record with your glasses’ or earbuds’ mic when connected" value={settings.prefer_bluetooth_mic} onChange={(v) => update({ prefer_bluetooth_mic: v })} />
          <SettingsRow title="Open hands-free mode" sub="For glasses, earbuds and the car" onPress={() => router.push('/hands-free')} />
        </SettingsSection>

        <NotificationSections />

        <SettingsSection title="Privacy & safety">
          <SettingsRow first title="Blocked accounts" sub="People and anonymous voices you’ve blocked" onPress={() => router.push('/settings/blocked')} />
        </SettingsSection>

        <SettingsSection title="Devices">
          <SettingsRow first title="Pair Alexa, glasses or VR" sub="Enter the 6-digit code your device shows or says" onPress={() => router.push('/settings/devices')} />
        </SettingsSection>

        {wwtb.data === true && (
          <SettingsSection title="Team">
            <SettingsRow first title="WWTB dashboard" sub="Your team’s topic board, chat and rundown"
              onPress={() => void Linking.openURL(config.wwtbUrl).catch(() => toast('Couldn’t open WWTB.', 'error'))} />
          </SettingsSection>
        )}

        <SettingsSection title="About">
          <SettingsRow first title={LEGAL_PAGES.guidelines.label} onPress={() => openLegal('guidelines')} />
          <SettingsRow title={LEGAL_PAGES.safety.label} onPress={() => openLegal('safety')} />
          <SettingsRow title={LEGAL_PAGES.privacy.label} onPress={() => openLegal('privacy')} />
          <SettingsRow title={LEGAL_PAGES.terms.label} onPress={() => openLegal('terms')} />
          <SettingsRow title={LEGAL_PAGES.support.label} sub={SUPPORT_EMAIL} onPress={() => openLegal('support')} />
        </SettingsSection>

        {profile && (
          <SettingsSection title="Your data">
            <SettingsRow
              first
              title="Download your data"
              sub="A copy of everything you’ve shared"
              onPress={() => {
                toast('Preparing your data…');
                downloadMyData().catch((e: Error) => toast(e.message, 'error'));
              }}
            />
            <SettingsRow title="Delete account" sub="Permanently remove your account and pods" danger onPress={() => router.push('/settings/delete-account')} />
          </SettingsSection>
        )}

        {profile && <Button kind="glass" title="Log out" onPress={() => void signOut().then(() => router.replace('/'))} />}

        <Faint style={styles.footer}>
          {BRAND.name} · {mode === 'demo' ? 'Demo mode (no backend configured)' : 'Connected'} · {config.webUrl.replace(/^https?:\/\//, '')}
        </Faint>
        <Faint style={styles.footer}>{runningVersion(Constants.expoConfig?.version)}</Faint>
      </View>
    </AccountScreen>
  );
}

const CAPTION_LABEL: Record<CaptionSize, string> = { standard: 'Standard', large: 'Large', off: 'Off' };

const styles = StyleSheet.create({
  sections: { gap: 22 },
  rates: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginLeft: 'auto' },
  rate: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6, borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)', backgroundColor: 'rgba(255,255,255,0.05)' },
  rateOn: { borderColor: 'transparent' },
  rateText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 13 },
  footer: { textAlign: 'center', fontSize: 12 },
});

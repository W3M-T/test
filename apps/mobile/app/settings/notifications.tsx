import { DEFAULT_PUSH_PREFS, type PushCategory } from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon, type IconName } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { getApi } from '@/lib/api';
import { pushPermission, pushSupported, registerForPush } from '@/lib/push';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

const ROWS: { key: PushCategory; icon: IconName; title: string; sub: string }[] = [
  { key: 'replies', icon: 'mic', title: 'Voice replies & duets', sub: 'When someone talks back to you' },
  { key: 'comments', icon: 'comment', title: 'Comments', sub: 'Text comments on your blurbs' },
  { key: 'follows', icon: 'user', title: 'New followers', sub: 'When someone follows you' },
  { key: 'likes', icon: 'heart', title: 'Likes', sub: 'Can be a lot — they’re always in your inbox' },
  { key: 'moderation', icon: 'flag', title: 'Account & safety', sub: 'Reviews, removals and account notices' },
];

export default function NotificationSettings() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const api = getApi();
  const settings = useQuery({ queryKey: ['server-settings'], queryFn: () => api.getSettings() });
  const [prefs, setPrefs] = useState(DEFAULT_PUSH_PREFS);
  const [permission, setPermission] = useState<'granted' | 'denied' | 'undetermined'>('undetermined');

  useEffect(() => {
    if (settings.data) setPrefs(settings.data.push);
  }, [settings.data]);
  useEffect(() => {
    pushPermission().then(setPermission).catch(() => {});
  }, []);

  const toggle = async (key: PushCategory, on: boolean) => {
    const next = { ...prefs, [key]: on };
    setPrefs(next);
    try {
      await api.updateSettings({ push: next });
      qc.invalidateQueries({ queryKey: ['server-settings'] });
    } catch (e) {
      setPrefs(prefs);
      toast((e as Error).message, 'error');
    }
  };

  return (
    <View style={styles.root}>
      <ScreenHeader title="Notifications" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        {pushSupported(api) && permission !== 'granted' && (
          <Glass style={styles.banner} intensity={30}>
            <Text style={styles.bannerText}>
              {permission === 'denied' ? 'Notifications are off for Poddn in your phone’s settings.' : 'Push notifications aren’t turned on yet.'}
            </Text>
            {permission === 'undetermined' && (
              <GradientButton size="sm" title="Turn on" onPress={() => registerForPush(api, { prompt: true }).then(() => pushPermission().then(setPermission))} />
            )}
          </Glass>
        )}
        <Glass style={styles.list} intensity={30}>
          {ROWS.map((r, i) => (
            <View key={r.key} style={[styles.row, i > 0 && styles.divider]}>
              <Icon name={r.icon} size={20} color={colors.textSecondary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.title}>{r.title}</Text>
                <Text style={styles.sub}>{r.sub}</Text>
              </View>
              <Switch value={prefs[r.key]} onValueChange={(v) => toggle(r.key, v)} trackColor={{ true: colors.accent, false: 'rgba(255,255,255,0.2)' }} thumbColor="#fff" accessibilityLabel={r.title} />
            </View>
          ))}
        </Glass>
        <Text style={styles.foot}>Everything still shows up in your Inbox. These only control push notifications.</Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 16, gap: 14, paddingTop: 8 },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18 },
  bannerText: { flex: 1, color: colors.text, fontFamily: fonts.semibold, fontSize: 14, lineHeight: 19 },
  list: { borderRadius: 20 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  title: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
  sub: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, marginTop: 2 },
  foot: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, textAlign: 'center' },
});

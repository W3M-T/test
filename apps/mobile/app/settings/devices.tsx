import { displayPairingCode, normalizePairingCode, PAIRING_CODE_LENGTH, timeAgo } from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon, type IconName } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { useActions } from '@/hooks/use-actions';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { config } from '@/lib/config';
import { confirm, earcon } from '@/lib/feedback';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

const KIND_ICON: Record<string, IconName> = { alexa: 'speaker', glasses: 'glasses', vr: 'gamepad', web: 'phone', other: 'link' };

const HOW_TO: { icon: IconName; title: string; body: string }[] = [
  { icon: 'speaker', title: 'Alexa', body: 'Say “Alexa, ask Poddn to link my account.” Alexa reads you a code.' },
  { icon: 'gamepad', title: 'Quest / VR', body: 'Open the Poddn listener in your headset browser and choose “Link device”. The code appears on screen.' },
  { icon: 'glasses', title: 'Glasses & companions', body: 'Any device using the Poddn Device API shows a code the same way. Earbuds and Bluetooth glasses need no pairing — they just work.' },
];

export default function Devices() {
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const { requireAuth } = useActions();
  const api = getApi();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<React.ComponentRef<typeof TextInput>>(null);
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => api.listDevices() });

  const claim = async () => {
    if (!requireAuth()) return;
    setBusy(true);
    try {
      const res = await api.claimDeviceCode(code);
      if (res.ok) {
        confirm('posted', 'success');
        track('device_paired', { kind: res.device_kind ?? 'other' });
        toast(`Linked ${res.device_label ?? 'device'}`, 'success');
        setCode('');
        qc.invalidateQueries({ queryKey: ['devices'] });
      } else {
        earcon('error');
        toast(res.error ?? 'That code didn’t work.', 'error');
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const unlink = async (id: string, label: string) => {
    try {
      await api.revokeDevice(id);
      toast(`Unlinked ${label}`);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      qc.invalidateQueries({ queryKey: ['devices'] });
    }
  };

  const digits = code.padEnd(PAIRING_CODE_LENGTH, ' ').split('');
  return (
    <View style={styles.root}>
      <ScreenHeader title="Devices" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} keyboardShouldPersistTaps="handled">
        <Text style={styles.lede}>Enter the code your speaker says or your headset shows.</Text>
        <Pressable onPress={() => input.current?.focus()} style={styles.codeRow} accessibilityLabel={`Pairing code ${displayPairingCode(code)}`}>
          {digits.map((d, i) => (
            <View key={i} style={[styles.digit, i === 3 && { marginLeft: 12 }, i === code.length && styles.digitActive]}>
              <Text style={styles.digitText}>{d.trim()}</Text>
            </View>
          ))}
          <TextInput
            ref={input}
            value={code}
            onChangeText={(t) => setCode(normalizePairingCode(t))}
            keyboardType="number-pad"
            maxLength={PAIRING_CODE_LENGTH}
            style={styles.hiddenInput}
            autoFocus
            onSubmitEditing={() => code.length === PAIRING_CODE_LENGTH && claim()}
          />
        </Pressable>
        <GradientButton title="Link device" size="lg" onPress={claim} loading={busy} disabled={code.length !== PAIRING_CODE_LENGTH} />
        <Text style={styles.alt}>No phone handy? Enter it at {config.webUrl.replace(/^https?:\/\//, '')}/link</Text>

        <Text style={styles.section}>Linked</Text>
        {(devices.data ?? []).length === 0 ? (
          <Text style={styles.muted}>Nothing linked yet.</Text>
        ) : (
          <Glass style={styles.list} intensity={30}>
            {(devices.data ?? []).map((d) => (
              <View key={d.id} style={styles.deviceRow}>
                <Icon name={KIND_ICON[d.device_kind] ?? 'link'} size={22} color={colors.accentSoft} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.deviceName}>{d.device_label}</Text>
                  <Text style={styles.deviceMeta}>Linked {timeAgo(d.created_at)} ago{d.last_used_at ? ` · used ${timeAgo(d.last_used_at)} ago` : ''}</Text>
                </View>
                <Pressable onPress={() => unlink(d.id, d.device_label)} hitSlop={8} accessibilityLabel={`Unlink ${d.device_label}`}>
                  <Text style={styles.unlink}>Unlink</Text>
                </Pressable>
              </View>
            ))}
          </Glass>
        )}

        <Text style={styles.section}>How to get a code</Text>
        {HOW_TO.map((h) => (
          <Glass key={h.title} style={styles.how} intensity={25}>
            <Icon name={h.icon} size={22} color={colors.accentSoft} />
            <View style={{ flex: 1 }}>
              <Text style={styles.deviceName}>{h.title}</Text>
              <Text style={styles.howBody}>{h.body}</Text>
            </View>
          </Glass>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 18, gap: 16, paddingTop: 8 },
  lede: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, textAlign: 'center' },
  codeRow: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginVertical: 8 },
  digit: { width: 46, height: 60, borderRadius: 14, borderWidth: 1, borderColor: colors.glassBorder, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  digitActive: { borderColor: colors.accent },
  digitText: { color: colors.text, fontFamily: fonts.extrabold, fontSize: 28 },
  hiddenInput: { position: 'absolute', opacity: 0, width: 1, height: 1 },
  alt: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13, textAlign: 'center' },
  section: { color: colors.text, fontFamily: fonts.bold, fontSize: 18, marginTop: 10 },
  muted: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 14 },
  list: { borderRadius: 20 },
  deviceRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  deviceName: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  deviceMeta: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, marginTop: 2 },
  unlink: { color: colors.danger, fontFamily: fonts.bold, fontSize: 13 },
  how: { flexDirection: 'row', gap: 12, borderRadius: 18, padding: 14, alignItems: 'flex-start' },
  howBody: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, marginTop: 2 },
});

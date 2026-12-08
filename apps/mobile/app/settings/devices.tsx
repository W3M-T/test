/**
 * Pair a device, laid out like poddn.com/link: the three steps, one big code field and the
 * Link button. The app adds the list of linked devices (the website sends people here for it).
 */
import { normalizePairingCode, PAIRING_CODE_LENGTH, timeAgo } from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { AccountScreen, Button, Faint, Muted, Notice, SettingsRow, SettingsSection, accountStyles } from '@/components/account-card';
import { Icon } from '@/components/ui/icon';
import { useActions } from '@/hooks/use-actions';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { confirm, earcon } from '@/lib/feedback';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function Devices() {
  const toast = useToast();
  const qc = useQueryClient();
  const { requireAuth } = useActions();
  const api = getApi();
  const params = useLocalSearchParams<{ code?: string }>();
  const [code, setCode] = useState(() => normalizePairingCode(params.code ?? ''));
  const [busy, setBusy] = useState(false);
  const [linked, setLinked] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => api.listDevices() });

  const claim = async () => {
    if (!requireAuth()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.claimDeviceCode(code);
      if (res.ok) {
        confirm('posted', 'success');
        track('device_paired', { kind: res.device_kind ?? 'other' });
        setLinked(res.device_label ?? 'Your device');
        setCode('');
        qc.invalidateQueries({ queryKey: ['devices'] });
      } else {
        earcon('error');
        setError(res.error ?? 'That code didn’t work. Check it and try again.');
      }
    } catch (e) {
      setError((e as Error).message);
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

  const list = devices.data ?? [];
  return (
    <AccountScreen eyebrow="Pair a device" title={linked ? `${linked} is linked` : 'Link your glasses, speaker or headset'}>
      <View style={styles.icons} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Icon name="glasses" size={22} color={colors.textTertiary} />
        <Icon name="speaker" size={22} color={colors.textTertiary} />
        <Icon name="headphones" size={22} color={colors.textTertiary} />
      </View>

      {linked ? (
        <>
          <Muted>You can like, save, follow and comment from {linked} now. Manage devices anytime here in Settings → Devices.</Muted>
          <Button kind="glass" title="Link another device" onPress={() => setLinked(null)} />
        </>
      ) : (
        <>
          <View style={styles.steps}>
            {[
              <>On Alexa, say <Text style={styles.b}>“Alexa, ask Poddn to link my account.”</Text></>,
              <>On glasses or a headset, open Poddn and choose <Text style={styles.b}>Link this device</Text>.</>,
              <>Enter the 6-digit code it shows or says.</>,
            ].map((t, i) => (
              <View key={i} style={styles.step}>
                <Text style={styles.stepNum}>{i + 1}.</Text>
                <Text style={styles.stepText}>{t}</Text>
              </View>
            ))}
          </View>
          <View style={accountStyles.field}>
            <Text style={accountStyles.label}>Device code</Text>
            <TextInput
              value={code}
              onChangeText={(t) => { setCode(normalizePairingCode(t)); setError(null); }}
              keyboardType="number-pad"
              maxLength={PAIRING_CODE_LENGTH}
              placeholder="000 000"
              placeholderTextColor={colors.textTertiary}
              style={[accountStyles.input, styles.code]}
              autoFocus={!params.code}
              accessibilityLabel="Device code"
              onSubmitEditing={() => code.length === PAIRING_CODE_LENGTH && void claim()}
            />
            <Faint style={{ fontSize: 13 }}>Codes expire after 10 minutes.</Faint>
          </View>
          <Button title={busy ? 'Linking…' : 'Link device'} disabled={busy || code.length !== PAIRING_CODE_LENGTH} onPress={() => void claim()} />
          {!!error && <Notice tone="err">{error}</Notice>}
        </>
      )}

      {list.length > 0 && (
        <SettingsSection title="Linked devices">
          {list.map((d, i) => (
            <SettingsRow
              key={d.id}
              first={i === 0}
              title={d.device_label}
              sub={`Linked ${timeAgo(d.created_at)} ago${d.last_used_at ? ` · used ${timeAgo(d.last_used_at)} ago` : ''}`}
            >
              <Button small kind="glass" title="Unlink" onPress={() => void unlink(d.id, d.device_label)} />
            </SettingsRow>
          ))}
        </SettingsSection>
      )}
    </AccountScreen>
  );
}

const styles = StyleSheet.create({
  icons: { flexDirection: 'row', gap: 14 },
  steps: { gap: 6 },
  step: { flexDirection: 'row', gap: 8, paddingLeft: 4 },
  stepNum: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21, minWidth: 14 },
  stepText: { flex: 1, color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 14.5, lineHeight: 21 },
  b: { fontFamily: fonts.bold, color: colors.text },
  code: { height: 68, textAlign: 'center', fontSize: 30, letterSpacing: 9, fontFamily: fonts.extrabold, fontVariant: ['tabular-nums'] },
});

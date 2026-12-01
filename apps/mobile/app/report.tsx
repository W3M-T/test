/**
 * Report anything (blurb, comment, profile) with the full reason list. Reports go to the
 * moderation queue; urgent reasons (child safety, self-harm, violence) jump the line.
 */
import { MODERATION_SLA_HOURS, REPORT_REASONS, URGENT_REASONS, type ReportReason, type ReportTarget } from '@poddn/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon } from '@/components/ui/icon';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { confirm } from '@/lib/feedback';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function Report() {
  const { target, id, name } = useLocalSearchParams<{ target: ReportTarget; id: string; name?: string }>();
  const router = useRouter();
  const toast = useToast();
  const insets = useSafeAreaInsets();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      const res = await getApi().report(target, id, reason, details);
      track('report', { target, reason });
      confirm('save', 'success');
      toast(res.duplicate ? 'You’ve already reported this — we’re on it.' : `Thanks. We review reports within ${MODERATION_SLA_HOURS} hours.`, 'success');
      router.back();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Report {target === 'profile' ? 'profile' : target}</Text>
        {!!name && <Text style={styles.subtitle} numberOfLines={2}>{name}</Text>}
        <Text style={styles.lede}>Why are you reporting this? The person won’t know it was you.</Text>
        <View style={styles.list}>
          {REPORT_REASONS.map((r) => {
            const on = reason === r.id;
            return (
              <Pressable key={r.id} onPress={() => setReason(r.id)} style={[styles.row, on && styles.rowOn]} accessibilityRole="radio" accessibilityState={{ checked: on }}>
                <Text style={styles.rowText}>{r.label}</Text>
                <View style={[styles.radio, on && styles.radioOn]}>{on && <Icon name="check" size={14} color="#fff" />}</View>
              </Pressable>
            );
          })}
        </View>
        {reason && URGENT_REASONS.includes(reason) && (
          <View style={styles.urgent}>
            <Icon name="flag" size={16} color={colors.warning} />
            <Text style={styles.urgentText}>
              {reason === 'self_harm'
                ? 'If someone is in immediate danger, call your local emergency number. In the US you can call or text 988.'
                : 'This goes to the front of our queue. If someone is in immediate danger, contact local emergency services.'}
            </Text>
          </View>
        )}
        <TextInput
          value={details}
          onChangeText={setDetails}
          placeholder="Anything else we should know? (optional)"
          placeholderTextColor={colors.textTertiary}
          style={styles.details}
          multiline
          maxLength={500}
          accessibilityLabel="Details"
        />
        <GradientButton title="Submit report" size="lg" onPress={submit} disabled={!reason} loading={busy} />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bgRaised },
  content: { padding: 20, gap: 12 },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 22 },
  subtitle: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 14, marginTop: -6 },
  lede: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21 },
  list: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
  rowOn: { backgroundColor: 'rgba(255,45,111,0.12)' },
  rowText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.textTertiary, alignItems: 'center', justifyContent: 'center' },
  radioOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  urgent: { flexDirection: 'row', gap: 10, padding: 12, borderRadius: 14, backgroundColor: 'rgba(255,193,69,0.12)' },
  urgentText: { flex: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 13, lineHeight: 18 },
  details: { minHeight: 80, borderRadius: 16, padding: 14, backgroundColor: 'rgba(255,255,255,0.07)', color: colors.text, fontFamily: fonts.medium, fontSize: 15, textAlignVertical: 'top' },
});

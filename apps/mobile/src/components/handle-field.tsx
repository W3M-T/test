/**
 * Username input with live availability: format feedback instantly, server check after a
 * short pause (taken / reserved / recently released), and tappable suggestions.
 */
import { handleFormatProblem, normalizeHandle, type HandleCheck } from '@poddn/core';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Icon } from '@/components/ui/icon';
import { getApi } from '@/lib/api';
import { colors, fonts } from '@/theme';

export type HandleState = { handle: string; ok: boolean; checking: boolean };

export function HandleField({
  value, onChange, current, onState, autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  /** The user's current handle (always "available" to them). */
  current?: string | null;
  onState?: (s: HandleState) => void;
  autoFocus?: boolean;
}) {
  const [result, setResult] = useState<HandleCheck | null>(null);
  const [checking, setChecking] = useState(false);
  const handle = normalizeHandle(value);
  const formatProblem = handle ? handleFormatProblem(handle) : null;
  const unchanged = !!current && handle === current.toLowerCase();

  useEffect(() => {
    setResult(null);
    if (!handle || formatProblem || unchanged) {
      setChecking(false);
      return;
    }
    setChecking(true);
    let cancelled = false;
    const t = setTimeout(() => {
      getApi()
        .checkHandle(handle)
        .then((r) => { if (!cancelled) setResult(r); })
        .catch(() => { if (!cancelled) setResult(null); })
        .finally(() => { if (!cancelled) setChecking(false); });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [handle, formatProblem, unchanged]);

  const ok = unchanged || (!formatProblem && !!result?.available && result.handle === handle);
  const message = !handle ? null : formatProblem ?? (unchanged ? 'This is your username.' : checking ? null : result?.reason ?? (ok ? 'Available' : null));

  useEffect(() => {
    onState?.({ handle, ok, checking });
  }, [handle, ok, checking, onState]);

  return (
    <View style={{ gap: 8 }}>
      <View style={[styles.box, !!handle && !ok && !checking && styles.bad, ok && handle !== '' && styles.good]}>
        <Text style={styles.at}>@</Text>
        <TextInput
          value={value}
          onChangeText={(t) => onChange(normalizeHandle(t))}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="username"
          textContentType="username"
          autoFocus={autoFocus}
          maxLength={24}
          placeholder="username"
          placeholderTextColor={colors.textTertiary}
          style={styles.input}
          accessibilityLabel="Username"
          accessibilityHint="3 to 24 letters, numbers, underscores or periods"
        />
        {checking ? (
          <ActivityIndicator color={colors.textSecondary} />
        ) : ok && handle ? (
          <Icon name="check" size={20} color={colors.success} />
        ) : handle ? (
          <Icon name="close" size={20} color={colors.danger} />
        ) : null}
      </View>
      {!!message && (
        <Text style={[styles.msg, { color: ok ? colors.success : colors.danger }]} accessibilityLiveRegion="polite">{message}</Text>
      )}
      {!ok && !!result?.suggestions.length && (
        <View style={styles.suggestions}>
          <Text style={styles.try}>Try</Text>
          {result.suggestions.map((s) => (
            <Pressable key={s} onPress={() => onChange(s)} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Use ${s}`}>
              <Text style={styles.chipText}>@{s}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'center', borderRadius: 16, paddingHorizontal: 16, height: 52, gap: 8, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.06)' },
  good: { borderColor: 'rgba(61,220,151,0.6)' },
  bad: { borderColor: 'rgba(255,77,79,0.6)' },
  at: { color: colors.textTertiary, fontFamily: fonts.bold, fontSize: 18 },
  input: { flex: 1, color: colors.text, fontFamily: fonts.medium, fontSize: 16, height: '100%' },
  msg: { fontFamily: fonts.semibold, fontSize: 13, marginLeft: 4 },
  suggestions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  try: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 13, marginRight: 2 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: colors.border },
  chipText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 13 },
});

import type { ErrorBoundaryProps } from 'expo-router';
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Aurora } from '@/components/ui/aurora';
import { EmptyState } from '@/components/ui/empty-state';
import { GradientButton } from '@/components/ui/gradient-button';
import { captureError } from '@/lib/monitoring';
import { colors, fonts } from '@/theme';

/** Route-level error boundary (expo-router): report the crash, offer a retry instead of a white screen. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    captureError(error, { boundary: 'route' });
  }, [error]);
  return (
    <View style={styles.root}>
      <Aurora topic={null} active={false} />
      <EmptyState icon="waves" title="Something went quiet" body="That screen hit a problem. We’ve been notified." action={<GradientButton title="Try again" onPress={retry} />} />
      {__DEV__ && <Text style={styles.dev}>{error.message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  dev: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, marginTop: 12, paddingHorizontal: 24, textAlign: 'center' },
});

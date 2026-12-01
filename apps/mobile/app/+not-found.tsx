import { Link } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { Aurora } from '@/components/ui/aurora';
import { EmptyState } from '@/components/ui/empty-state';
import { colors, fonts } from '@/theme';

export default function NotFound() {
  return (
    <View style={styles.root}>
      <Aurora topic={null} />
      <EmptyState icon="waves" title="Nothing to hear here" body="This page doesn’t exist." />
      <Link href="/" style={styles.link}><Text style={styles.linkText}>Back to the feed</Text></Link>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  link: { marginTop: 8 },
  linkText: { color: colors.accentSoft, fontFamily: fonts.bold, fontSize: 16 },
});

import type { ReactNode } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '@/theme';
import { Icon, type IconName } from './icon';

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View style={styles.wrap}>
      <View style={styles.iconRing}>
        <Icon name={icon} size={28} color={colors.accentSoft} />
      </View>
      <Text style={styles.title}>{title}</Text>
      {!!body && <Text style={styles.body}>{body}</Text>}
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
  iconRing: {
    width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,45,111,0.12)', borderWidth: 1, borderColor: 'rgba(255,45,111,0.3)', marginBottom: 6,
  },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 18, textAlign: 'center' },
  body: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, textAlign: 'center', maxWidth: 320, marginBottom: 8 },
});

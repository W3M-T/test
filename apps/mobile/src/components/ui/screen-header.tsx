import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, fonts } from '@/theme';
import { Glass } from './glass';
import { Icon, type IconName } from './icon';

export function ScreenHeader({
  title, right, back = true, backIcon = 'back', overlay = false,
}: {
  title?: string;
  right?: ReactNode;
  back?: boolean;
  backIcon?: IconName;
  overlay?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 6 }, overlay && styles.overlay]} pointerEvents="box-none">
      <View style={styles.side}>
        {back && (
          <Pressable
            onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={8}
          >
            <Glass style={styles.round} intensity={30}>
              <Icon name={backIcon} size={20} />
            </Glass>
          </Pressable>
        )}
      </View>
      {!!title && <Text style={styles.title} numberOfLines={1}>{title}</Text>}
      <View style={[styles.side, { alignItems: 'flex-end' }]}>{right}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 8, zIndex: 10 },
  overlay: { position: 'absolute', top: 0, left: 0, right: 0 },
  side: { minWidth: 90 },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontFamily: fonts.bold, fontSize: 17, flex: 1, textAlign: 'center' },
});

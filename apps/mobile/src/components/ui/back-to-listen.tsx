import { useRouter } from 'expo-router';
import { Pressable, StyleSheet } from 'react-native';
import { Glass } from './glass';
import { Icon } from './icon';

/** Search and the inbox open from the Listen header, so they lead back there. */
export function BackToListen() {
  const router = useRouter();
  return (
    <Pressable onPress={() => router.navigate('/')} accessibilityRole="button" accessibilityLabel="Back to Listen" hitSlop={8}>
      <Glass style={styles.round} intensity={30}>
        <Icon name="back" size={20} />
      </Glass>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});

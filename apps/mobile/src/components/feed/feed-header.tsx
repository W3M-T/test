import type { FeedMode } from '@poddn/core';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { useVoice } from '@/providers/voice';
import { colors, fonts } from '@/theme';

const MODES: { mode: Exclude<FeedMode, 'topic'>; label: string }[] = [
  { mode: 'following', label: 'Following' },
  { mode: 'for_you', label: 'For You' },
  { mode: 'trending', label: 'Trending' },
];

export function FeedHeader({
  mode, onChange, onHandsFree,
}: {
  mode: FeedMode;
  onChange: (m: Exclude<FeedMode, 'topic'>) => void;
  onHandsFree: () => void;
}) {
  const insets = useSafeAreaInsets();
  const voice = useVoice();
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + 6 }]} pointerEvents="box-none">
      <Pressable onPress={onHandsFree} accessibilityRole="button" accessibilityLabel="Hands-free mode for glasses and earbuds" hitSlop={8}>
        <Glass style={styles.round} intensity={30}>
          <Icon name="glasses" size={20} />
        </Glass>
      </Pressable>
      <Glass style={styles.segment} intensity={35}>
        {MODES.map((m) => {
          const active = m.mode === mode;
          return (
            <Pressable
              key={m.mode}
              onPress={() => onChange(m.mode)}
              style={[styles.segItem, active && styles.segActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.segText, active && styles.segTextActive]}>{m.label}</Text>
            </Pressable>
          );
        })}
      </Glass>
      <Pressable
        onPress={() => (voice.listening ? voice.stop() : voice.start())}
        accessibilityRole="button"
        accessibilityLabel={voice.listening ? 'Stop listening' : 'Voice command'}
        hitSlop={8}
      >
        <Glass style={[styles.round, voice.listening && styles.listening]} intensity={30}>
          <Icon name={voice.listening ? 'ear' : 'waves'} size={20} color={voice.listening ? colors.accent : colors.text} />
        </Glass>
      </Pressable>
      {voice.listening && (
        <View style={[styles.heard, { top: insets.top + 56 }]} pointerEvents="none">
          <Glass style={styles.heardInner} intensity={50}>
            <Text style={styles.heardText}>{voice.partial ? `“${voice.partial}”` : 'Listening… try “next”, “like that”, “reply”'}</Text>
          </Glass>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12,
  },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
  listening: { borderColor: colors.accent },
  segment: { flexDirection: 'row', borderRadius: 999, padding: 4 },
  segItem: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999 },
  segActive: { backgroundColor: 'rgba(255,255,255,0.16)' },
  segText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 14 },
  segTextActive: { color: colors.text, fontFamily: fonts.bold },
  heard: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  heardInner: { borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10 },
  heardText: { color: colors.text, fontFamily: fonts.semibold, fontSize: 14 },
});

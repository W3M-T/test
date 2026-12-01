import { topicGradient, type AuthorSummary } from '@poddn/core';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '@/theme';
import { Icon } from './icon';

function hueFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

export function Avatar({
  author, size = 40, ring = false,
}: {
  author: Pick<AuthorSummary, 'handle' | 'display_name' | 'avatar_url'>;
  size?: number;
  ring?: boolean;
}) {
  const anonymous = author.handle === 'anonymous';
  const hue = hueFor(author.handle);
  const initials = (author.display_name || author.handle)
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();
  const inner = author.avatar_url ? (
    <Image source={{ uri: author.avatar_url }} style={{ width: size, height: size, borderRadius: size / 2 }} contentFit="cover" />
  ) : (
    <LinearGradient
      colors={anonymous ? ['#3B2D6B', '#1E1544'] : [`hsl(${hue}, 80%, 64%)`, `hsl(${(hue + 50) % 360}, 75%, 42%)`]}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }}
    >
      {anonymous ? (
        <Icon name="incognito" size={size * 0.5} color={colors.textSecondary} />
      ) : (
        <Text style={{ color: '#fff', fontFamily: fonts.bold, fontSize: size * 0.38 }}>{initials}</Text>
      )}
    </LinearGradient>
  );
  if (!ring) return inner;
  return (
    <LinearGradient colors={topicGradient(null)} style={[styles.ring, { borderRadius: (size + 6) / 2, padding: 2.5 }]}>
      <View style={{ borderRadius: size / 2, borderWidth: 2, borderColor: colors.bg }}>{inner}</View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({ ring: { alignSelf: 'flex-start' } });

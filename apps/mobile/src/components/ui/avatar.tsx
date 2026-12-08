import { initials, topicGradient, type AuthorSummary } from '@poddn/core';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '@/theme';

/** Same hue as the website's avatarGradient(), so a person has the same colours everywhere. */
export function hueFor(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}

/** The website's avatar: a gradient circle with initials ("?" when anonymous), the photo on top. */
export function Avatar({
  author, size = 40, ring = false, anonymous,
}: {
  author: Pick<AuthorSummary, 'handle' | 'display_name' | 'avatar_url'>;
  size?: number;
  ring?: boolean;
  /** Defaults to the "anonymous" stand-in handle. */
  anonymous?: boolean;
}) {
  const anon = anonymous ?? author.handle === 'anonymous';
  const hue = hueFor(author.handle);
  const photo = !anon && author.avatar_url ? author.avatar_url : null;
  const inner = (
    <View style={[styles.circle, { width: size, height: size, borderRadius: size / 2 }]}>
      <LinearGradient
        colors={anon ? ['#3a3a40', '#1a1a1e'] : [`hsl(${hue}, 80%, 62%)`, `hsl(${(hue + 40) % 360}, 85%, 48%)`]}
        start={{ x: 0, y: 0 }}
        end={{ x: 1, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <Text style={[styles.initials, { fontSize: size * 0.36 }]} allowFontScaling={false}>
        {anon ? '?' : initials(author.handle || author.display_name)}
      </Text>
      {/* Over the initials, so a photo that fails to load still leaves the initials. */}
      {photo && <Image source={{ uri: photo }} style={StyleSheet.absoluteFill} contentFit="cover" />}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.edge, { borderRadius: size / 2 }]} />
    </View>
  );
  if (!ring) return inner;
  return (
    <LinearGradient colors={topicGradient(null)} style={[styles.ring, { borderRadius: (size + 6) / 2, padding: 2.5 }]}>
      <View style={{ borderRadius: size / 2, borderWidth: 2, borderColor: colors.bg }}>{inner}</View>
    </LinearGradient>
  );
}

const styles = StyleSheet.create({
  circle: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  initials: { color: '#fff', fontFamily: fonts.extrabold, letterSpacing: -0.4 },
  edge: { borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.25)' },
  ring: { alignSelf: 'flex-start' },
});

/**
 * "Find me elsewhere": someone's website and socials, as on poddn.com/@handle, and the fields for
 * editing your own. Links open outside Poddn (the system browser, or that site's own app), and
 * every chip carries the arrow that says so. Only canonical https links are drawn or opened
 * (profileLinks in @poddn/core checks them again, whatever the server sent).
 */
import {
  EXTERNAL_GLYPH, linkPlatform, normalizeSocial, normalizeWebsite, profileLinks, SOCIAL_PLATFORMS, SOCIALS_MAX,
  type LinkDraft, type LinkKey, type ProfileLink, type SocialKey,
} from '@poddn/core';
import { useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Icon } from '@/components/ui/icon';
import { accountStyles } from '@/components/account-card';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

/** A 24×24 line icon from path data (the same data the website draws). */
export function LinkGlyph({ paths, size = 18, color = colors.text }: { paths: readonly string[]; size?: number; color?: string }) {
  const svg = (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" pointerEvents="none">
      {paths.map((d) => <Path key={d} d={d} />)}
    </Svg>
  );
  // Same as <Icon>: on web an <svg> isn't positioned, so it would paint under <Glass> layers.
  return Platform.OS === 'web' ? <View pointerEvents="none">{svg}</View> : svg;
}

export function ProfileLinks({ profile }: { profile: { handle: string; website?: unknown; socials?: unknown } }) {
  const toast = useToast();
  const links = profileLinks(profile);
  if (links.length === 0) return null;
  const open = (l: ProfileLink) => void Linking.openURL(l.url).catch(() => toast('Couldn’t open that link.', 'error'));
  return (
    <View style={styles.findMe} accessibilityLabel={`Find @${profile.handle} elsewhere`}>
      <Text style={styles.findTitle} accessibilityRole="header">Find me elsewhere</Text>
      <View style={styles.chips}>
        {links.map((l) => (
          <Pressable
            key={l.key}
            onPress={() => open(l)}
            accessibilityRole="link"
            accessibilityLabel={l.key === 'website' ? `Website, ${l.handle}` : `${l.name}, ${l.handle}`}
            accessibilityHint="Opens outside Poddn"
            style={({ pressed }) => [styles.chip, l.key === 'website' && styles.chipSite, pressed && { opacity: 0.75 }]}
          >
            <LinkGlyph paths={l.glyph} color={colors.accentSoft} />
            <Text style={styles.chipText} numberOfLines={1}>{l.label}</Text>
            <LinkGlyph paths={EXTERNAL_GLYPH} size={14} color={colors.textTertiary} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/**
 * Website and socials on Edit profile. The website is always there; a social gets a field when
 * you pick it from the row of places underneath, and the × takes it away again. Each field takes
 * a username or a pasted link and shows exactly where it will point.
 */
export function LinksEditor({ links, onChange, problem }: { links: LinkDraft; onChange: (next: LinkDraft) => void; problem: string | null }) {
  const [shown, setShown] = useState<SocialKey[]>(() => SOCIAL_PLATFORMS.filter((p) => (links[p.key] ?? '') !== '').map((p) => p.key));
  const [touched, setTouched] = useState<Partial<Record<LinkKey, boolean>>>({});
  const [added, setAdded] = useState<SocialKey | null>(null);
  const set = (key: LinkKey, text: string) => onChange({ ...links, [key]: text });
  const remove = (key: SocialKey) => {
    setShown((s) => s.filter((k) => k !== key));
    const { [key]: _gone, ...rest } = links;
    onChange(rest);
  };
  const rest = SOCIAL_PLATFORMS.filter((p) => !shown.includes(p.key));
  const full = shown.length >= SOCIALS_MAX;

  const field = (key: LinkKey) => {
    const p = linkPlatform(key);
    const text = links[key] ?? '';
    const result = text.trim() ? (key === 'website' ? normalizeWebsite(text) : normalizeSocial(key, text)) : null;
    const error = result && !result.ok && touched[key] ? result.message : null;
    const removable = key !== 'website' || text !== '';
    return (
      <View key={key} style={{ gap: 4 }}>
        <View style={[styles.box, !!error && styles.boxBad]}>
          <LinkGlyph paths={p.glyph} size={20} color={colors.textSecondary} />
          <TextInput
            value={text}
            onChangeText={(t) => set(key, t)}
            onBlur={() => setTouched((t) => ({ ...t, [key]: true }))}
            autoFocus={added === key}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="off"
            spellCheck={false}
            keyboardType="url"
            maxLength={400}
            placeholder={key === 'website' ? p.placeholder : `${p.name}: ${p.placeholder}`}
            placeholderTextColor={colors.textTertiary}
            style={styles.input}
            accessibilityLabel={key === 'website' ? 'Website' : `${p.name} ${p.accepts}`}
          />
          {removable && (
            <Pressable
              onPress={() => (key === 'website' ? set(key, '') : remove(key))}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${p.name}`}
              style={styles.x}
            >
              <Icon name="close" size={16} color={colors.textTertiary} />
            </Pressable>
          )}
        </View>
        {error ? (
          <Text style={[styles.note, styles.noteBad]} accessibilityRole="alert">{error}</Text>
        ) : result?.ok ? (
          <Text style={styles.note} numberOfLines={2}>Goes to {result.url.replace(/^https:\/\/(www\.)?/, '')}</Text>
        ) : null}
      </View>
    );
  };

  return (
    <>
      <View style={accountStyles.field}>
        <Text style={accountStyles.label}>Website</Text>
        {field('website')}
      </View>
      <View style={accountStyles.field}>
        <Text style={accountStyles.label}>Socials <Text style={styles.labelHint}>· where else people can find you</Text></Text>
        {shown.map((key) => field(key))}
        {rest.length > 0 && !full && (
          <View style={styles.add}>
            {rest.map((p) => (
              <Pressable
                key={p.key}
                onPress={() => { setShown((s) => [...s, p.key]); setAdded(p.key); }}
                style={({ pressed }) => [styles.addChip, pressed && { opacity: 0.75 }]}
                accessibilityRole="button"
                accessibilityLabel={`Add ${p.name}`}
              >
                <LinkGlyph paths={p.glyph} size={14} color={colors.textSecondary} />
                <Text style={styles.addText}>{p.name}</Text>
              </Pressable>
            ))}
          </View>
        )}
        {full && <Text style={styles.note}>That’s the most you can list ({SOCIALS_MAX}). Remove one to add another.</Text>}
        {!!problem && <Text style={[styles.note, styles.noteBad]} accessibilityRole="alert">{problem}</Text>}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  findMe: { gap: 10 },
  findTitle: { color: colors.textTertiary, fontFamily: fonts.extrabold, fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingLeft: 13, paddingRight: 12, borderRadius: 999, maxWidth: '100%',
    backgroundColor: colors.glassStrong, borderWidth: 1, borderColor: colors.glassBorder,
  },
  chipSite: { backgroundColor: 'rgba(17,232,249,0.12)', borderColor: 'rgba(17,232,249,0.4)' },
  chipText: { color: colors.text, fontFamily: fonts.bold, fontSize: 14.5, letterSpacing: -0.15, flexShrink: 1 },
  box: {
    flexDirection: 'row', alignItems: 'center', gap: 10, height: 52, borderRadius: 16, borderWidth: 1, paddingLeft: 14, paddingRight: 6,
    borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.06)',
  },
  boxBad: { borderColor: 'rgba(255,77,79,0.6)' },
  input: { flex: 1, minWidth: 0, height: '100%', color: colors.text, fontFamily: fonts.medium, fontSize: 16 },
  x: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  note: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12.5, lineHeight: 17 },
  noteBad: { color: '#ffb3b3' },
  labelHint: { color: colors.textTertiary, fontFamily: fonts.medium },
  add: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  addChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, height: 34, paddingHorizontal: 12, borderRadius: 999,
    backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  addText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 13 },
});

/**
 * A profile, laid out like poddn.com/@handle: one glass card with the photo, the counts, the
 * name and bio, "Find me elsewhere" (website and socials), the buttons and the Pods / Replies tabs, then the pods as tiles. On your own
 * profile: Record a pod, Edit profile and Settings, plus private lists of your pods that aren't
 * live yet and your anonymous pods, as on the website. The app adds a Saved tab for you.
 */
import { ago, brandHue, formatCount, formatDuration, getTopic, pendingStatus, profileLinks, type BlurbCard, type PendingPodStatus, type Profile } from '@poddn/core';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { Aurora } from '@/components/ui/aurora';
import { Avatar } from '@/components/ui/avatar';
import { Glass } from '@/components/ui/glass';
import { ProfileLinks } from '@/components/profile-links';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon } from '@/components/ui/icon';
import { SiteIcon } from '@/components/ui/site-icons';
import { useActions } from '@/hooks/use-actions';
import { useSafety } from '@/hooks/use-safety';
import { getApi, type ProfileTab } from '@/lib/api';
import { useFollowState } from '@/lib/card-store';
import { config } from '@/lib/config';
import { colors, fonts, TAB_BAR_HEIGHT } from '@/theme';

const TABS: { tab: ProfileTab; label: string }[] = [
  { tab: 'blurbs', label: 'Pods' },
  { tab: 'replies', label: 'Replies' },
  { tab: 'saved', label: 'Saved' },
];

export function ProfileView({ profile, header, self, withTabBar = false }: {
  profile: Profile;
  header?: ReactNode;
  self: boolean;
  /** Leave room for the tab bar under the list (the You tab). */
  withTabBar?: boolean;
}) {
  const [tab, setTab] = useState<ProfileTab>('blurbs');
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const actions = useActions();
  const safety = useSafety();
  const following = useFollowState(profile.id, !!profile.viewer_follows);
  const followerDelta = following === !!profile.viewer_follows ? 0 : following ? 1 : -1;
  const tabs = self ? TABS : TABS.filter((t) => t.tab !== 'saved');
  const firstName = (profile.display_name || profile.handle).split(' ')[0];

  const blurbs = useQuery({
    queryKey: ['profile-blurbs', profile.id, tab],
    queryFn: () => getApi().getProfileBlurbs(profile.id, tab),
  });
  const all = blurbs.data ?? [];
  // Your own list also holds pods only you can see: those go in their own private lists.
  const pending = self && tab === 'blurbs' ? all.filter((b) => b.status !== 'ready' && b.status !== 'removed') : [];
  const anonymous = self && tab === 'blurbs' ? all.filter((b) => b.status === 'ready' && b.is_anonymous) : [];
  const tiles = all.filter((b) => b.status === 'ready' && !(self && tab === 'blurbs' && b.is_anonymous));

  const tile = Math.floor((Math.min(width, 760) - 16 * 2 - 10) / 2);
  const open = (b: BlurbCard) => router.push({ pathname: '/blurb/[id]', params: { id: b.id, autoplay: '1' } });
  const hue = profile.topics?.[0] ?? null;

  return (
    <View style={{ flex: 1 }}>
      <Aurora topic={hue} active={false} />
      <ScrollView
        contentContainerStyle={{ paddingBottom: (withTabBar ? TAB_BAR_HEIGHT + 26 : 24) + insets.bottom }}
        showsVerticalScrollIndicator={false}
      >
        {header}
        <View style={styles.page}>
          <Glass style={styles.head} intensity={40}>
            <View style={styles.top}>
              <Avatar author={profile} size={92} />
              <View style={styles.stats}>
                <Stat value={profile.blurb_count} label="Pods" />
                <Stat value={profile.follower_count + followerDelta} label="Followers" divider />
                <Stat value={profile.following_count} label="Following" divider />
              </View>
            </View>
            <View>
              <View style={styles.nameRow}>
                <Text style={styles.name} numberOfLines={1}>@{profile.handle}</Text>
                {profile.is_verified && <Icon name="verified" size={20} color={colors.verified} />}
              </View>
              {!!profile.bio && <Text style={styles.bio}>{profile.bio}</Text>}
            </View>
            <ProfileLinks profile={profile} />

            {self ? (
              <View style={{ gap: 8 }}>
                <View style={styles.actions}>
                  <GradientButton title="Record" icon={<SiteIcon name="mic" size={18} color={colors.onAccent} />} onPress={() => router.push('/record')} style={{ flex: 1 }} />
                  <GlassButton label="Edit profile" onPress={() => router.push('/settings/profile')} />
                  <GlassButton label="Settings" square onPress={() => router.push('/settings')}>
                    <Icon name="settings" size={20} />
                  </GlassButton>
                </View>
                {/* Only you see this: nobody else is shown an empty "Find me elsewhere". */}
                {profileLinks(profile).length === 0 && (
                  <Pressable onPress={() => router.push('/settings/profile')} accessibilityRole="button" style={({ pressed }) => [styles.addLinks, pressed && { opacity: 0.8 }]}>
                    <Text style={styles.addLinksTitle}>Add your website and socials</Text>
                    <Text style={styles.addLinksBody}>So people who love a pod can find you elsewhere.</Text>
                  </Pressable>
                )}
                <Pressable onPress={() => void Linking.openURL(`${config.webUrl}/privacy#kids`)} accessibilityRole="link" hitSlop={6}>
                  <Text style={styles.care}>Kids’ privacy and getting help</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.actions}>
                {following ? (
                  <GlassButton label={`Following ${firstName}`} grow onPress={() => actions.follow(profile.id, !!profile.viewer_follows, false)} />
                ) : (
                  <GradientButton title="Follow" onPress={() => actions.follow(profile.id, !!profile.viewer_follows, true)} style={{ flex: 1 }} />
                )}
                <Pressable onPress={() => safety.profileMenu(profile)} accessibilityRole="button" accessibilityLabel="More options" hitSlop={6} style={styles.more}>
                  <SiteIcon name="more" size={18} color={colors.text} />
                </Pressable>
              </View>
            )}

            <View style={styles.tabs} accessibilityRole="tablist">
              {tabs.map((t) => (
                <Pressable key={t.tab} onPress={() => setTab(t.tab)} style={[styles.tab, tab === t.tab && styles.tabActive]} accessibilityRole="tab" accessibilityState={{ selected: tab === t.tab }}>
                  <Text style={[styles.tabText, tab === t.tab && styles.tabTextActive]}>{t.label}</Text>
                </Pressable>
              ))}
            </View>
          </Glass>

          {pending.length > 0 && (
            <Glass style={styles.private} intensity={40}>
              <View style={styles.privateHead}>
                <Text style={styles.h2}>Not live yet</Text>
                <Text style={styles.privateNote}>Only you can see these</Text>
              </View>
              {pending.map((b) => {
                const s = pendingStatus({ status: b.status as PendingPodStatus, created_at: b.created_at });
                return (
                  <View key={b.id} style={styles.row}>
                    <View style={styles.rowTop}>
                      <Text style={[styles.chip, s.tone === 'warn' && styles.chipWarn, s.tone === 'err' && styles.chipErr]}>{s.label}</Text>
                      {b.is_anonymous && <Text style={styles.anonChip}>Anonymous</Text>}
                      <Text style={styles.rowMeta}>{[getTopic(b.topic)?.name, formatDuration(b.duration_ms), ago(b.created_at)].filter(Boolean).join(' · ')}</Text>
                    </View>
                    <Text style={styles.rowCaption}>{b.caption?.trim() || 'Untitled pod'}</Text>
                    <Text style={styles.rowDetail}>{s.detail}</Text>
                  </View>
                );
              })}
            </Glass>
          )}

          {anonymous.length > 0 && (
            <Glass style={styles.private} intensity={40}>
              <View style={styles.privateHead}>
                <Text style={styles.h2}>Your anonymous pods</Text>
                <Text style={styles.privateNote}>Only you can see these are yours</Text>
              </View>
              {anonymous.map((b) => (
                <Pressable key={b.id} style={styles.row} onPress={() => open(b)} accessibilityRole="button">
                  <View style={styles.rowTop}>
                    <Text style={styles.anonChip}>Anonymous</Text>
                    <Text style={styles.rowMeta}>{[getTopic(b.topic)?.name, formatDuration(b.duration_ms), ago(b.created_at)].filter(Boolean).join(' · ')}</Text>
                  </View>
                  <Text style={styles.rowCaption}>{b.title?.trim() || b.caption?.trim() || 'Untitled pod'}</Text>
                </Pressable>
              ))}
            </Glass>
          )}

          {blurbs.isLoading ? (
            <ActivityIndicator color={colors.accent} style={{ marginTop: 40 }} />
          ) : tiles.length === 0 ? (
            <Text style={styles.empty}>{tab === 'saved' ? 'Nothing saved yet. Tap the bookmark on a pod, or say “save it” while listening.' : 'Nothing here yet.'}</Text>
          ) : (
            <View style={styles.grid}>
              {tiles.map((b) => <ProfileTile key={b.id} card={b} width={tile} onPress={() => open(b)} />)}
            </View>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

/** The website's profile tile: topic pill, the title, then the length and likes. */
function ProfileTile({ card, width, onPress }: { card: BlurbCard; width: number; onPress: () => void }) {
  const hue = getTopic(card.topic)?.hue ?? brandHue;
  const height = Math.round(width / 0.78);
  const id = `t${card.id.replace(/[^a-z0-9]/gi, '')}`;
  const rings = width * 0.84;
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.tile, { width, height }, pressed && { opacity: 0.85 }]} accessibilityRole="button" accessibilityLabel={card.title ?? 'Pod'}>
      <Svg style={StyleSheet.absoluteFill} width={width} height={height}>
        <Defs>
          <RadialGradient id={id} cx="50%" cy="30%" r="90%">
            <Stop offset="0" stopColor={`hsl(${hue}, 70%, 35%)`} stopOpacity={0.16} />
            <Stop offset="0.75" stopColor={colors.bgRaised} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width={width} height={height} fill={colors.bgRaised} />
        <Rect width={width} height={height} fill={`url(#${id})`} />
      </Svg>
      <View style={[styles.rings, { width: rings, height: rings, borderRadius: rings / 2, top: height * 0.12, left: (width - rings) / 2 }]}>
        <View style={[styles.ringMid, { width: rings * 0.62, height: rings * 0.62, borderRadius: rings * 0.31 }]}>
          <View style={[styles.ringIn, { width: rings * 0.38, height: rings * 0.38, borderRadius: rings * 0.19 }]} />
        </View>
      </View>
      <Text style={styles.tilePill}>{getTopic(card.topic)?.name ?? 'Pod'}</Text>
      <Text style={styles.tileTitle} numberOfLines={4}>{card.title ?? card.transcript?.slice(0, 90)}</Text>
      <View style={styles.tileMeta}>
        <Text style={styles.tileMetaText}>{formatDuration(card.duration_ms)}</Text>
        <Text style={styles.tileMetaText}>♥ {formatCount(card.like_count)}</Text>
      </View>
    </Pressable>
  );
}

function GlassButton({ label, onPress, square, grow, children }: { label: string; onPress: () => void; square?: boolean; grow?: boolean; children?: ReactNode }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.glassBtn, square && styles.glassSquare, grow && { flex: 1 }, pressed && { opacity: 0.8 }]}
    >
      {children ?? <Text style={styles.glassBtnText} numberOfLines={1}>{label}</Text>}
    </Pressable>
  );
}

function Stat({ value, label, divider }: { value: number; label: string; divider?: boolean }) {
  return (
    <View style={[styles.stat, divider && styles.statDivider]}>
      <Text style={styles.statValue}>{formatCount(Math.max(0, value))}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: 16, paddingTop: 8 },
  head: { borderRadius: 28, padding: 24, gap: 18 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 20 },
  stats: { flex: 1, flexDirection: 'row', justifyContent: 'space-around' },
  stat: { alignItems: 'center', paddingHorizontal: 8, flexShrink: 1 },
  statDivider: { borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.1)' },
  statValue: { color: colors.text, fontFamily: fonts.bold, fontSize: 22, letterSpacing: -0.44 },
  statLabel: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 22, letterSpacing: -0.44, flexShrink: 1 },
  bio: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 16, lineHeight: 24, marginTop: 4 },
  actions: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  addLinks: { paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16, gap: 2, backgroundColor: 'rgba(17,232,249,0.06)', borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(17,232,249,0.4)' },
  addLinksTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  addLinksBody: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13 },
  care: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 13, textAlign: 'center', textDecorationLine: 'underline' },
  more: {
    width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
  },
  glassBtn: {
    height: 48, borderRadius: 999, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.glassStrong, borderWidth: 1, borderColor: colors.glassBorder,
  },
  glassSquare: { width: 48, paddingHorizontal: 0 },
  glassBtnText: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)', marginTop: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 14, borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
  tabActive: { borderBottomColor: colors.accent },
  tabText: { color: colors.textTertiary, fontFamily: fonts.bold, fontSize: 14 },
  tabTextActive: { color: colors.text },
  private: { borderRadius: 28, marginTop: 16, paddingVertical: 20, paddingHorizontal: 22, gap: 10 },
  privateHead: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 2 },
  h2: { color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  privateNote: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12.5 },
  row: { padding: 14, borderRadius: 16, backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  rowTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10 },
  chip: {
    overflow: 'hidden', fontFamily: fonts.bold, fontSize: 12, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999,
    backgroundColor: 'rgba(8,190,245,0.14)', color: '#bdeeff', borderWidth: 1, borderColor: 'rgba(8,190,245,0.35)',
  },
  chipWarn: { backgroundColor: 'rgba(255,176,32,0.12)', color: '#ffe2a8', borderColor: 'rgba(255,176,32,0.4)' },
  chipErr: { backgroundColor: 'rgba(255,77,79,0.1)', color: '#ffd0d0', borderColor: 'rgba(255,77,79,0.4)' },
  anonChip: { overflow: 'hidden', fontFamily: fonts.bold, fontSize: 12, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.1)', color: colors.textSecondary },
  rowMeta: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12.5 },
  rowCaption: { color: colors.text, fontFamily: fonts.semibold, fontSize: 15, marginTop: 10 },
  rowDetail: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13.5, lineHeight: 19, marginTop: 4 },
  empty: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, textAlign: 'center', padding: 40 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  tile: { borderRadius: 22, overflow: 'hidden', padding: 14, justifyContent: 'space-between', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  rings: { position: 'absolute', backgroundColor: 'rgba(255,255,255,0.02)', alignItems: 'center', justifyContent: 'center' },
  ringMid: { backgroundColor: 'rgba(255,255,255,0.035)', alignItems: 'center', justifyContent: 'center' },
  ringIn: { backgroundColor: 'rgba(255,255,255,0.07)' },
  tilePill: {
    alignSelf: 'flex-start', overflow: 'hidden', height: 28, lineHeight: 26, paddingHorizontal: 12, borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
    color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12.5,
  },
  tileTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15, lineHeight: 19, letterSpacing: -0.15 },
  tileMeta: { flexDirection: 'row', justifyContent: 'space-between' },
  tileMetaText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12 },
});

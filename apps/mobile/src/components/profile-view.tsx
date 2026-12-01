import { formatCount, type BlurbCard, type Profile } from '@poddn/core';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurbTile } from '@/components/blurb-tile';
import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon, type IconName } from '@/components/ui/icon';
import { useActions } from '@/hooks/use-actions';
import { getApi, type ProfileTab } from '@/lib/api';
import { useFollowState } from '@/lib/card-store';
import { colors, fonts, TAB_BAR_HEIGHT } from '@/theme';

const TABS: { tab: ProfileTab; icon: IconName; label: string }[] = [
  { tab: 'blurbs', icon: 'radio', label: 'Blurbs' },
  { tab: 'replies', icon: 'reply', label: 'Replies' },
  { tab: 'saved', icon: 'bookmark', label: 'Saved' },
];

export function ProfileView({ profile, header, self }: { profile: Profile; header?: ReactNode; self: boolean }) {
  const [tab, setTab] = useState<ProfileTab>('blurbs');
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const actions = useActions();
  const following = useFollowState(profile.id, !!profile.viewer_follows);
  const followerDelta = following === !!profile.viewer_follows ? 0 : following ? 1 : -1;
  const tabs = self ? TABS : TABS.filter((t) => t.tab !== 'saved');

  const blurbs = useQuery({
    queryKey: ['profile-blurbs', profile.id, tab],
    queryFn: () => getApi().getProfileBlurbs(profile.id, tab),
  });

  const tile = Math.floor((Math.min(width, 640) - 16 * 2 - 10) / 2);
  const open = (b: BlurbCard) => router.push({ pathname: '/blurb/[id]', params: { id: b.id, autoplay: '1' } });

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: TAB_BAR_HEIGHT + insets.bottom + 40 }} showsVerticalScrollIndicator={false}>
      {header}
      <View style={styles.top}>
        <Avatar author={profile} size={96} ring />
        <View style={styles.stats}>
          <Stat value={profile.blurb_count} label="Blurbs" />
          <View style={styles.divider} />
          <Stat value={profile.follower_count + followerDelta} label="Followers" />
          <View style={styles.divider} />
          <Stat value={profile.following_count} label="Following" />
        </View>
      </View>
      <View style={styles.info}>
        <View style={styles.nameRow}>
          <Text style={styles.name}>{profile.display_name || profile.handle}</Text>
          {profile.is_verified && <Icon name="verified" size={18} color={colors.verified} />}
        </View>
        <Text style={styles.handle}>@{profile.handle}</Text>
        {!!profile.bio && <Text style={styles.bio}>{profile.bio}</Text>}
      </View>
      <View style={styles.actions}>
        {self ? (
          <>
            <GradientButton title="Record a blurb" icon={<Icon name="mic" size={18} color="#fff" />} onPress={() => router.push('/record')} style={{ flex: 1 }} />
            <GradientButton title="Edit" variant="secondary" icon={<Icon name="user" size={18} />} onPress={() => router.push('/settings/profile')} />
          </>
        ) : following ? (
          <GradientButton title="Following" variant="secondary" icon={<Icon name="check" size={18} />} onPress={() => actions.follow(profile.id, !!profile.viewer_follows, false)} style={{ flex: 1 }} />
        ) : (
          <GradientButton title="Follow" icon={<Icon name="plus" size={18} color="#fff" />} onPress={() => actions.follow(profile.id, !!profile.viewer_follows, true)} style={{ flex: 1 }} />
        )}
      </View>

      <View style={styles.tabs}>
        {tabs.map((t) => (
          <Pressable key={t.tab} onPress={() => setTab(t.tab)} style={[styles.tab, tab === t.tab && styles.tabActive]} accessibilityRole="tab" accessibilityLabel={t.label} accessibilityState={{ selected: tab === t.tab }}>
            <Icon name={t.icon} size={22} color={tab === t.tab ? colors.text : colors.textTertiary} />
          </Pressable>
        ))}
      </View>

      {blurbs.isLoading ? (
        <ActivityIndicator color={colors.accent} style={{ marginTop: 40 }} />
      ) : (blurbs.data ?? []).length === 0 ? (
        <EmptyState
          icon={tab === 'saved' ? 'bookmark' : 'mic'}
          title={tab === 'saved' ? 'Nothing saved yet' : self ? 'Your voice goes here' : 'No blurbs yet'}
          body={tab === 'saved' ? 'Say “save it” while listening, or tap the bookmark.' : self ? 'Tap the mic and say what you think. 90 seconds is plenty.' : undefined}
        />
      ) : (
        <View style={styles.grid}>
          {(blurbs.data ?? []).map((b) => (
            <BlurbTile key={b.id} card={b} size={tile} onPress={() => open(b)} />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{formatCount(Math.max(0, value))}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 20, paddingTop: 8 },
  stats: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around' },
  divider: { width: 1, height: 28, backgroundColor: colors.border },
  stat: { alignItems: 'center', gap: 2 },
  statValue: { color: colors.text, fontFamily: fonts.bold, fontSize: 19 },
  statLabel: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 12 },
  info: { paddingHorizontal: 20, paddingTop: 14, gap: 3 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.text, fontFamily: fonts.bold, fontSize: 20 },
  handle: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 14 },
  bio: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, marginTop: 6 },
  actions: { flexDirection: 'row', gap: 10, paddingHorizontal: 20, paddingTop: 16 },
  tabs: { flexDirection: 'row', marginTop: 20, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 13, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  tabActive: { borderBottomColor: colors.accent },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingHorizontal: 16, paddingTop: 16 },
});

import { timeAgo, type AppNotification, nameOf } from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Avatar } from '@/components/ui/avatar';
import { EmptyState } from '@/components/ui/empty-state';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon, type IconName } from '@/components/ui/icon';
import { getApi } from '@/lib/api';
import { pushPermission, pushSupported, registerForPush } from '@/lib/push';
import { BackToListen } from '@/components/ui/back-to-listen';
import { Glass } from '@/components/ui/glass';
import { useSession } from '@/providers/session';
import { colors, fonts, TAB_BAR_HEIGHT, type } from '@/theme';

const COPY: Record<AppNotification['type'], { verb: string; icon: IconName; color: string }> = {
  follow: { verb: 'started following you', icon: 'user', color: '#7C8CFF' },
  like: { verb: 'liked your pod', icon: 'heart', color: colors.accent },
  reply: { verb: 'replied with their voice', icon: 'mic', color: colors.success },
  duet: { verb: 'dueted your pod', icon: 'waves', color: colors.warning },
  comment: { verb: 'commented', icon: 'comment', color: '#5ED0FF' },
  mention: { verb: 'mentioned you', icon: 'hash', color: '#C98BFF' },
  moderation: { verb: 'Poddn safety team', icon: 'flag', color: colors.warning },
};

export default function Inbox() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { profile } = useSession();
  const qc = useQueryClient();
  const api = getApi();
  const q = useQuery({ queryKey: ['notifications', profile?.id], queryFn: () => api.getNotifications(), enabled: !!profile });
  // Soft prompt: only ask for push permission when the user chooses to.
  const [askPush, setAskPush] = useState(false);
  useEffect(() => {
    if (!profile || !pushSupported(api)) return;
    pushPermission().then((s) => setAskPush(s === 'undetermined')).catch(() => {});
  }, [api, profile]);

  useFocusEffect(
    useCallback(() => {
      if (!profile) return;
      const t = setTimeout(() => {
        api.markNotificationsRead().then(() => qc.invalidateQueries({ queryKey: ['notifications'] })).catch(() => {});
      }, 1500);
      return () => clearTimeout(t);
    }, [api, profile, qc]),
  );

  if (!profile) {
    return (
      <View style={[styles.root, styles.center]}>
        <EmptyState icon="bell" title="Hear who’s talking back" body="Sign in to see replies, follows and likes." action={<GradientButton title="Sign in" onPress={() => router.push('/sign-in')} />} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={q.data ?? []}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ paddingTop: insets.top + 12, paddingBottom: TAB_BAR_HEIGHT + insets.bottom + 40, paddingHorizontal: 16 }}
        ListHeaderComponent={
          <View style={{ marginBottom: 16, gap: 14 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <BackToListen />
              <Text style={type.hero}>Inbox</Text>
            </View>
            {askPush && (
              <Glass style={styles.ask} intensity={30}>
                <Icon name="bell" size={22} color={colors.accentSoft} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.askTitle}>Hear when people reply</Text>
                  <Text style={styles.askBody}>Get a notification for voice replies, comments and new followers. You choose which in Settings.</Text>
                </View>
                <GradientButton
                  size="sm"
                  title="Turn on"
                  onPress={() => registerForPush(api, { prompt: true }).finally(() => setAskPush(false))}
                />
              </Glass>
            )}
          </View>
        }
        refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => { q.refetch(); }} tintColor={colors.accent} />}
        ListEmptyComponent={q.isLoading ? undefined : <EmptyState icon="bell" title="Quiet for now" body="When people reply to your voice, you’ll hear about it here." />}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        renderItem={({ item }) => {
          const c = COPY[item.type];
          return (
            <Pressable
              style={styles.row}
              onPress={() => {
                if (item.blurb) router.push({ pathname: '/blurb/[id]', params: { id: item.blurb.id, autoplay: '1' } });
                else if (item.actor) router.push({ pathname: '/u/[handle]', params: { handle: item.actor.handle } });
              }}
            >
              <View>
                <Avatar author={item.type === 'moderation' ? { handle: 'poddn', display_name: 'Poddn', avatar_url: null } : item.actor ?? { handle: 'anonymous', display_name: 'Anonymous', avatar_url: null }} size={46} />
                <View style={[styles.kind, { backgroundColor: c.color }]}>
                  <Icon name={c.icon} size={11} color="#fff" filled={item.type === 'like'} />
                </View>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                {item.type === 'moderation' ? (
                  <Text style={styles.text}>
                    <Text style={styles.actor}>{c.verb}</Text> · {item.message ?? 'An update about your content.'}
                  </Text>
                ) : (
                  <Text style={styles.text}>
                    <Text style={styles.actor}>{item.actor ? nameOf(item.actor) : 'Someone anonymous'}</Text> {c.verb}
                  </Text>
                )}
                {item.blurb?.title && <Text style={styles.sub} numberOfLines={1}>“{item.blurb.title}”</Text>}
              </View>
              <View style={{ alignItems: 'flex-end', gap: 6 }}>
                <Text style={styles.time}>{timeAgo(item.created_at)}</Text>
                {!item.read_at && <View style={styles.unread} />}
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
  sep: { height: 1, backgroundColor: colors.border },
  kind: { position: 'absolute', right: -2, bottom: -2, width: 20, height: 20, borderRadius: 10, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.bg },
  text: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, lineHeight: 20 },
  actor: { color: colors.text, fontFamily: fonts.bold },
  sub: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13 },
  time: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 12 },
  unread: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.accent },
  ask: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20 },
  askTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  askBody: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 12, lineHeight: 17, marginTop: 2 },
});

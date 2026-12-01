import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BlurbRow } from '@/components/blurb-row';
import { BlurbPage } from '@/components/feed/blurb-page';
import { EmptyState } from '@/components/ui/empty-state';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { useActions } from '@/hooks/use-actions';
import { getApi, type ReportReason } from '@/lib/api';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useToast } from '@/providers/toast';
import { colors, fonts } from '@/theme';

export default function BlurbDetail() {
  const { id, autoplay } = useLocalSearchParams<{ id: string; autoplay?: string }>();
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const toast = useToast();
  const qc = useQueryClient();
  const actions = useActions();
  const player = usePlayer();
  const controls = usePlayerControls();
  const api = getApi();

  const blurb = useQuery({ queryKey: ['blurb', id], queryFn: () => api.getBlurb(id) });
  const replies = useQuery({ queryKey: ['replies', id], queryFn: () => api.getReplies(id) });
  const queue = useMemo(() => (blurb.data ? [blurb.data, ...(replies.data ?? [])] : []), [blurb.data, replies.data]);
  const key = `thread:${id}`;

  // Conversation mode: the original, then every voice reply, back to back.
  useEffect(() => {
    if (!blurb.data || replies.isLoading) return;
    if (player.queueKey !== key) {
      const alreadyPlaying = player.current?.id === blurb.data.id && player.playing;
      controls.setQueue(key, queue, 0, { autoplay: autoplay === '1' || alreadyPlaying || player.playing, source: 'thread' });
    } else {
      controls.append(key, queue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blurb.data, replies.data]);

  const more = () => {
    const b = blurb.data;
    if (!b) return;
    const report = (reason: ReportReason) => api.report(b.id, reason).then(() => toast('Thanks — we’ll review it.', 'success'));
    const options = b.viewer.is_author
      ? [{ text: 'Delete blurb', style: 'destructive' as const, onPress: () => api.deleteBlurb(b.id).then(() => { qc.invalidateQueries(); router.back(); }) }]
      : [
          { text: 'Report spam', onPress: () => report('spam') },
          { text: 'Report harassment or hate', onPress: () => report('harassment') },
          ...(b.author.id ? [{ text: `Block ${b.author.display_name}`, style: 'destructive' as const, onPress: () => api.block(b.author.id!).then(() => { toast('Blocked'); qc.invalidateQueries(); router.back(); }) }] : []),
        ];
    if (Platform.OS === 'web') {
      const first = options[0];
      if (first && window.confirm(`${first.text}?`)) first.onPress();
      return;
    }
    Alert.alert('Options', undefined, [...options, { text: 'Cancel', style: 'cancel' as const }]);
  };

  if (blurb.isLoading) {
    return <View style={[styles.root, styles.center]}><ActivityIndicator color={colors.accent} /></View>;
  }
  if (!blurb.data) {
    return (
      <View style={[styles.root, styles.center]}>
        <ScreenHeader overlay />
        <EmptyState icon="waves" title="This blurb isn’t available" body="It may have been removed by its author." />
      </View>
    );
  }

  const b = blurb.data;
  const pageHeight = Math.min(height * 0.86, 760);
  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }} showsVerticalScrollIndicator={false}>
        <BlurbPage card={b} height={pageHeight} active={player.queueKey === key && player.index === 0} topInset={insets.top} bottomInset={12} />
        <View style={styles.thread}>
          <View style={styles.threadHeader}>
            <Text style={styles.threadTitle}>Conversation</Text>
            <Text style={styles.threadCount}>{replies.data?.length ?? 0} {replies.data?.length === 1 ? 'voice' : 'voices'}</Text>
          </View>
          <View style={styles.threadActions}>
            <GradientButton title="Reply with your voice" icon={<Icon name="mic" size={18} color="#fff" />} onPress={() => actions.reply(b)} style={{ flex: 1 }} />
            <Pressable onPress={() => actions.openComments(b)} accessibilityRole="button" accessibilityLabel="Comments">
              <Glass style={styles.commentBtn} intensity={30}>
                <Icon name="comment" size={20} />
                <Text style={styles.commentCount}>{b.comment_count}</Text>
              </Glass>
            </Pressable>
          </View>
          {replies.isLoading ? (
            <ActivityIndicator color={colors.accent} />
          ) : (replies.data ?? []).length === 0 ? (
            <Text style={styles.noReplies}>No voice replies yet. Be the first to talk back.</Text>
          ) : (
            (replies.data ?? []).map((r, i) => (
              <BlurbRow key={r.id} card={r} list={queue} listKey={key} index={i + 1} source="thread" showParent={false} />
            ))
          )}
        </View>
      </ScrollView>
      <ScreenHeader
        overlay
        right={
          <Pressable onPress={more} accessibilityRole="button" accessibilityLabel="More options" hitSlop={8}>
            <Glass style={styles.round} intensity={30}><Icon name="more" size={20} /></Glass>
          </Pressable>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  thread: { paddingHorizontal: 16, gap: 12, paddingTop: 8 },
  threadHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
  threadTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 20 },
  threadCount: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 13 },
  threadActions: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  commentBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 46, paddingHorizontal: 16, borderRadius: 23 },
  commentCount: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  noReplies: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, textAlign: 'center', paddingVertical: 20 },
  round: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
});

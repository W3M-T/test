import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { FeedHeader, type HomeMode } from '@/components/feed/feed-header';
import { FeedPager } from '@/components/feed/feed-pager';
import { Aurora } from '@/components/ui/aurora';
import { EmptyState } from '@/components/ui/empty-state';
import { GradientButton } from '@/components/ui/gradient-button';
import { useFeed } from '@/hooks/use-feed';
import { usePlayer } from '@/providers/player';
import { colors } from '@/theme';

export default function HomeFeed() {
  // `t` is a nonce from voice commands: saying "trending" again after tapping another tab must
  // still switch, even though the `mode` param itself didn't change.
  const params = useLocalSearchParams<{ mode?: HomeMode; t?: string }>();
  const router = useRouter();
  const [mode, setMode] = useState<HomeMode>(params.mode ?? 'for_you');
  // A category chosen in the row under the tabs plays in place, as on the website.
  const [topic, setTopic] = useState<string | null>(null);
  useEffect(() => {
    if (params.mode) {
      setMode(params.mode);
      setTopic(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.mode, params.t]);
  const pickMode = (m: HomeMode) => {
    setMode(m);
    setTopic(null);
  };

  const feed = useFeed(topic ? 'topic' : mode, topic);
  // The pod on screen here (not one playing from another list): its category gets a dot at the top.
  const player = usePlayer();
  const nowTopic = player.queueKey?.startsWith('home:') ? player.current?.topic ?? null : null;

  return (
    <View style={styles.root}>
      {feed.isLoading ? (
        <View style={styles.center}>
          <Aurora topic={null} />
          <ActivityIndicator color={colors.accent} size="large" />
        </View>
      ) : feed.isError && feed.items.length === 0 ? (
        <View style={styles.center}>
          <Aurora topic={null} />
          <EmptyState
            icon="waves"
            title="Can’t reach Poddn"
            body="Check your connection — your feed will be right here."
            action={<GradientButton title="Try again" onPress={() => feed.refetch()} loading={feed.isRefetching} />}
          />
        </View>
      ) : feed.items.length === 0 ? (
        <View style={styles.center}>
          <Aurora topic={null} />
          <EmptyState
            icon={mode === 'following' && !topic ? 'users' : 'waves'}
            title={topic ? 'Nothing here yet' : mode === 'following' ? 'No one you follow has posted yet' : 'You’ve heard everything new'}
            body={topic ? 'Be the first voice in this category.' : mode === 'following' ? 'Follow voices you like from For You and they’ll show up here.' : 'Check back soon — or be the voice someone hears next.'}
            action={
              mode === 'following' && !topic
                ? <GradientButton title="Go to For You" onPress={() => pickMode('for_you')} />
                : <GradientButton title="Record a pod" onPress={() => router.push('/record')} />
            }
          />
        </View>
      ) : (
        <FeedPager
          key={topic ?? mode}
          queueKey={topic ? `home:topic:${topic}` : `home:${mode}`}
          items={feed.items}
          onNearEnd={() => {
            if (feed.hasNextPage && !feed.isFetchingNextPage) feed.fetchNextPage();
          }}
        />
      )}
      <FeedHeader mode={mode} topic={topic} nowTopic={nowTopic} onMode={pickMode} onTopic={setTopic} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});

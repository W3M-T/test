import type { FeedMode } from '@poddn/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { FeedHeader } from '@/components/feed/feed-header';
import { FeedPager } from '@/components/feed/feed-pager';
import { Aurora } from '@/components/ui/aurora';
import { EmptyState } from '@/components/ui/empty-state';
import { GradientButton } from '@/components/ui/gradient-button';
import { useFeed } from '@/hooks/use-feed';
import { colors } from '@/theme';

type HomeMode = Exclude<FeedMode, 'topic'>;

export default function HomeFeed() {
  // `t` is a nonce from voice commands: saying "trending" again after tapping another tab must
  // still switch, even though the `mode` param itself didn't change.
  const params = useLocalSearchParams<{ mode?: HomeMode; t?: string }>();
  const router = useRouter();
  const [mode, setMode] = useState<HomeMode>(params.mode ?? 'for_you');
  useEffect(() => {
    if (params.mode && params.mode !== mode) setMode(params.mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.mode, params.t]);

  const feed = useFeed(mode);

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
            icon={mode === 'following' ? 'users' : 'waves'}
            title={mode === 'following' ? 'No one you follow has posted yet' : 'You’ve heard everything new'}
            body={mode === 'following' ? 'Follow voices you like from For You and they’ll show up here.' : 'Check back soon — or be the voice someone hears next.'}
            action={
              mode === 'following'
                ? <GradientButton title="Go to For You" onPress={() => setMode('for_you')} />
                : <GradientButton title="Record a pod" onPress={() => router.push('/record')} />
            }
          />
        </View>
      ) : (
        <FeedPager
          key={mode}
          queueKey={`home:${mode}`}
          items={feed.items}
          onNearEnd={() => {
            if (feed.hasNextPage && !feed.isFetchingNextPage) feed.fetchNextPage();
          }}
        />
      )}
      <FeedHeader mode={mode} onChange={setMode} onHandsFree={() => router.push('/hands-free')} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});

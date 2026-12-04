import { brandHue, getTopic } from '@poddn/core';
import { useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { FeedPager } from '@/components/feed/feed-pager';
import { Aurora } from '@/components/ui/aurora';
import { EmptyState } from '@/components/ui/empty-state';
import { Glass } from '@/components/ui/glass';
import { ScreenHeader } from '@/components/ui/screen-header';
import { useFeed } from '@/hooks/use-feed';
import { colors, fonts } from '@/theme';

export default function TopicFeed() {
  const { slug, autoplay } = useLocalSearchParams<{ slug: string; autoplay?: string }>();
  const topic = getTopic(slug);
  const feed = useFeed('topic', slug);
  return (
    <View style={styles.root}>
      {feed.isLoading ? (
        <View style={styles.center}><Aurora topic={slug} /><ActivityIndicator color={colors.accent} /></View>
      ) : feed.items.length === 0 ? (
        <View style={styles.center}>
          <Aurora topic={slug} />
          <EmptyState icon="hash" title={`Nothing in ${topic?.name ?? slug} yet`} body="Start the conversation — tap the mic and pick this topic." />
        </View>
      ) : (
        <FeedPager
          queueKey={`topic:${slug}`}
          items={feed.items}
          withTabBar={false}
          autoplay={autoplay === '1' ? true : undefined}
          onNearEnd={() => feed.hasNextPage && !feed.isFetchingNextPage && feed.fetchNextPage()}
        />
      )}
      <ScreenHeader
        overlay
        right={
          <Glass style={styles.pill} intensity={35}>
            <View style={[styles.dot, { backgroundColor: `hsl(${topic?.hue ?? brandHue}, 90%, 66%)` }]} />
            <Text style={styles.pillText}>{topic?.name ?? slug}</Text>
          </Glass>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 38, borderRadius: 19 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
});

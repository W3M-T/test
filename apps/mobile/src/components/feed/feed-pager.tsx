/**
 * Vertical, full-screen, swipe-to-next feed bound to the player: the visible page and
 * the playing track are always the same blurb, whichever one moved first.
 */
import type { BlurbCard, ListenSource } from '@poddn/core';
import { useIsFocused } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { FlatList, StyleSheet, useWindowDimensions, View } from 'react-native';

interface ViewToken<T> { item: T; index?: number | null; isViewable: boolean }
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useSettings } from '@/providers/settings';
import { colors, TAB_BAR_HEIGHT } from '@/theme';
import { BlurbPage } from './blurb-page';

export function FeedPager({
  queueKey, items, onNearEnd, source = 'feed', withTabBar = true, autoplay,
}: {
  queueKey: string;
  items: BlurbCard[];
  onNearEnd?: () => void;
  source?: ListenSource;
  withTabBar?: boolean;
  autoplay?: boolean;
}) {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const player = usePlayer();
  const controls = usePlayerControls();
  const { settings } = useSettings();
  const focused = useIsFocused();
  const listRef = useRef<FlatList<BlurbCard>>(null);
  const visibleIndex = useRef(0);
  const owns = player.queueKey === queueKey;

  // Take over the player when this feed is focused and has content.
  useEffect(() => {
    if (!focused || items.length === 0) return;
    if (player.queueKey !== queueKey) {
      // A big-captions surface: it plays silently, on captions, until someone taps for sound.
      controls.setQueue(queueKey, items, visibleIndex.current, { autoplay: autoplay ?? settings.autoplay, source, captions: true });
    } else {
      // Same feed, new list: next pages, but also removals (a just-blocked author) and refetches.
      controls.sync(queueKey, items);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focused, items, queueKey]);

  // Remote / voice / auto-advance moved the player → follow it.
  useEffect(() => {
    if (!owns || player.index === visibleIndex.current) return;
    if (player.index >= 0 && player.index < items.length) {
      visibleIndex.current = player.index;
      listRef.current?.scrollToIndex({ index: player.index, animated: true });
    }
    if (player.index >= items.length - 3) onNearEnd?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player.index, owns]);

  // The user swiped → move the player.
  const onViewableItemsChanged = useRef(({ viewableItems }: { viewableItems: ViewToken<BlurbCard>[] }) => {
    const first = viewableItems.find((v) => v.isViewable);
    if (first?.index == null || first.index === visibleIndex.current) return;
    visibleIndex.current = first.index;
    swipeTo.current(first.index);
  }).current;
  const swipeTo = useRef((_i: number) => {});
  swipeTo.current = (i: number) => {
    if (player.queueKey === queueKey) controls.skipTo(i);
    if (i >= items.length - 3) onNearEnd?.();
  };

  // As on the website: the card sits a little above the bottom bar.
  const bottomInset = (withTabBar ? TAB_BAR_HEIGHT + 26 : 12) + insets.bottom;
  const renderItem = useCallback(({ item, index }: { item: BlurbCard; index: number }) => (
    <BlurbPage
      card={item}
      height={height}
      active={owns && player.index === index}
      topInset={insets.top}
      bottomInset={bottomInset}
    />
  ), [height, owns, player.index, insets.top, bottomInset]);

  return (
    <View style={styles.root}>
      <FlatList
        ref={listRef}
        data={items}
        keyExtractor={(b) => b.id}
        renderItem={renderItem}
        pagingEnabled
        decelerationRate="fast"
        snapToInterval={height}
        snapToAlignment="start"
        showsVerticalScrollIndicator={false}
        getItemLayout={(_d, index) => ({ length: height, offset: height * index, index })}
        onViewableItemsChanged={onViewableItemsChanged}
        viewabilityConfig={{ itemVisiblePercentThreshold: 60 }}
        windowSize={3}
        initialNumToRender={2}
        maxToRenderPerBatch={2}
        removeClippedSubviews
        extraData={player.index}
        onEndReached={onNearEnd}
        onEndReachedThreshold={2}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
});

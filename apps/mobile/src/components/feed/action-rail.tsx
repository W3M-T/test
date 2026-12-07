import { formatCount } from '@poddn/core';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring } from 'react-native-reanimated';
import { Glass } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import type { CardView } from '@/lib/card-store';
import { colors, fonts } from '@/theme';

export type RailLayout = 'column' | 'row';

function RailButton({
  icon, label, count, active, activeColor = colors.accent, onPress, size, layout,
}: {
  icon: IconName;
  label: string;
  count?: number;
  active?: boolean;
  activeColor?: string;
  onPress: () => void;
  size: number;
  layout: RailLayout;
}) {
  const s = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  const iconEl = (
    <Icon name={icon} size={layout === 'row' ? 20 : Math.round(size * 0.46)} color={active ? activeColor : colors.text} filled={active && (icon === 'heart' || icon === 'bookmark')} />
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      hitSlop={6}
      onPress={() => {
        s.value = withSequence(withSpring(0.82, { damping: 12, stiffness: 400 }), withSpring(1, { damping: 10 }));
        onPress();
      }}
      style={layout === 'row' ? styles.rowItem : styles.item}
    >
      <Animated.View style={style}>
        {layout === 'row' ? iconEl : (
          <Glass style={{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center' }} intensity={30}>
            {iconEl}
          </Glass>
        )}
      </Animated.View>
      {count !== undefined && <Text style={layout === 'row' ? styles.rowCount : styles.count}>{formatCount(count)}</Text>}
    </Pressable>
  );
}

/** Buttons in the rail: like, reply, comments, save, share. */
export const RAIL_BUTTONS = 5;
const RAIL_GAP = 10;

/** Height a column rail needs for a given button size (buttons + counts + gaps). */
export function railHeight(size: number) {
  return RAIL_BUTTONS * (size + 18) + (RAIL_BUTTONS - 1) * RAIL_GAP;
}

/** Largest button size whose column rail fits in `space`. */
export function railSizeFor(space: number) {
  return Math.floor((space - (RAIL_BUTTONS - 1) * RAIL_GAP) / RAIL_BUTTONS) - 18;
}

export const ActionRail = memo(function ActionRail({
  card, onLike, onReply, onComments, onShare, onSave, size = 50, layout = 'column',
}: {
  card: CardView;
  onLike: () => void;
  onReply: () => void;
  onComments: () => void;
  onShare: () => void;
  onSave: () => void;
  size?: number;
  layout?: RailLayout;
}) {
  const p = { size, layout };
  return (
    <View style={layout === 'row' ? styles.row : styles.rail}>
      <RailButton icon="heart" label={card.liked ? 'Unlike' : 'Like'} count={card.like_count} active={card.liked} onPress={onLike} {...p} />
      <RailButton icon="mic" label="Reply with your voice" count={card.reply_count} onPress={onReply} {...p} />
      <RailButton icon="comment" label="Comments" count={card.comment_count} onPress={onComments} {...p} />
      <RailButton icon="bookmark" label={card.saved ? 'Unsave' : 'Save'} count={card.save_count} active={card.saved} activeColor={colors.warning} onPress={onSave} {...p} />
      <RailButton icon="share" label="Share" count={card.share_count} onPress={onShare} {...p} />
    </View>
  );
});

const styles = StyleSheet.create({
  rail: { alignItems: 'center', gap: RAIL_GAP },
  item: { alignItems: 'center', gap: 3 },
  count: { color: colors.text, fontFamily: fonts.bold, fontSize: 12, textShadowColor: 'rgba(0,0,0,0.4)', textShadowRadius: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowItem: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8, paddingHorizontal: 4 },
  rowCount: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
});

import { formatCount } from '@poddn/core';
import { BlurView } from 'expo-blur';
import { memo } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring } from 'react-native-reanimated';
import { SiteIcon, type SiteIconName } from '@/components/ui/site-icons';
import type { CardView } from '@/lib/card-store';
import { colors, fonts } from '@/theme';

export type RailLayout = 'column' | 'row';

function RailButton({
  icon, label, text, active, activeColor = colors.accentSoft, onPress, size, layout,
}: {
  icon: SiteIconName;
  label: string;
  /** The count or word under the bubble ("Save", "Reply", "More"…). */
  text: string;
  active?: boolean;
  activeColor?: string;
  onPress: () => void;
  size: number;
  layout: RailLayout;
}) {
  const s = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: s.value }] }));
  const color = active ? activeColor : colors.text;
  const iconEl = <SiteIcon name={icon} size={layout === 'row' ? 20 : Math.round(size * 0.44)} color={color} filled={active} />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
      hitSlop={6}
      onPress={() => {
        s.value = withSequence(withSpring(0.9, { damping: 12, stiffness: 400 }), withSpring(1, { damping: 10 }));
        onPress();
      }}
      style={layout === 'row' ? styles.rowItem : styles.item}
    >
      <Animated.View style={style}>
        {layout === 'row' ? iconEl : (
          <View style={[styles.bubble, { width: size, height: size, borderRadius: size / 2 }]}>
            {Platform.OS !== 'android' && <BlurView intensity={30} tint="dark" style={StyleSheet.absoluteFill} />}
            <View style={[StyleSheet.absoluteFill, styles.bubbleFill]} />
            {iconEl}
          </View>
        )}
      </Animated.View>
      {/* Folded into the card there's no room for words, only counts. */}
      {(layout === 'column' || /\d/.test(text)) && (
        <Text style={layout === 'row' ? styles.rowCount : styles.count} numberOfLines={1}>{text}</Text>
      )}
    </Pressable>
  );
}

const RAIL_GAP = 14;
/** Bubble, the 5 px gap and the 15 px label under it. */
const LABEL = 20;

/** Height a column rail of `buttons` needs at a given bubble size. */
export function railHeight(size: number, buttons: number) {
  return buttons * (size + LABEL) + (buttons - 1) * RAIL_GAP;
}

/** Largest bubble whose column rail of `buttons` fits in `space`. */
export function railSizeFor(space: number, buttons: number) {
  return Math.floor((space - (buttons - 1) * RAIL_GAP) / buttons) - LABEL;
}

/** Buttons in the rail for this pod: like, reply, comments, share, save, (delete,) more. */
export function railButtons(mine: boolean) {
  return mine ? 7 : 6;
}

/** The website's action rail: like, reply, comments, share, save, then delete (your own) and more. */
export const ActionRail = memo(function ActionRail({
  card, mine, onLike, onReply, onComments, onShare, onSave, onDelete, onMore, size = 50, layout = 'column',
}: {
  card: CardView;
  mine: boolean;
  onLike: () => void;
  onReply: () => void;
  onComments: () => void;
  onShare: () => void;
  onSave: () => void;
  onDelete: () => void;
  onMore: () => void;
  size?: number;
  layout?: RailLayout;
}) {
  const p = { size, layout };
  return (
    <View style={layout === 'row' ? styles.row : styles.rail}>
      <RailButton icon="heart" label={card.liked ? 'Unlike' : 'Like'} text={formatCount(card.like_count)} active={card.liked} onPress={onLike} {...p} />
      <RailButton
        icon="reply"
        label={card.reply_count > 0 ? `Voice replies, ${card.reply_count}. Reply with your voice` : 'Reply with your voice'}
        text={card.reply_count > 0 ? formatCount(card.reply_count) : 'Reply'}
        onPress={onReply}
        {...p}
      />
      <RailButton icon="chat" label={`Comments, ${card.comment_count}`} text={formatCount(card.comment_count)} onPress={onComments} {...p} />
      <RailButton icon="share" label="Share" text={formatCount(card.share_count)} onPress={onShare} {...p} />
      <RailButton icon="bookmark" label={card.saved ? 'Unsave' : 'Save'} text={card.saved ? 'Saved' : 'Save'} active={card.saved} activeColor={colors.warning} onPress={onSave} {...p} />
      {mine && <RailButton icon="trash" label="Delete pod" text="Delete" onPress={onDelete} {...p} />}
      <RailButton icon="more" label="More options" text="More" onPress={onMore} {...p} />
    </View>
  );
});

const styles = StyleSheet.create({
  rail: { alignItems: 'center', gap: RAIL_GAP },
  item: { alignItems: 'center', gap: 5 },
  bubble: { overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.glassBorder },
  bubbleFill: { backgroundColor: Platform.OS !== 'android' ? 'rgba(255,255,255,0.1)' : 'rgba(40,40,44,0.72)' },
  count: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12, lineHeight: 15, textShadowColor: 'rgba(0,0,0,0.4)', textShadowRadius: 4 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingTop: 4, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  rowItem: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingVertical: 8, paddingHorizontal: 2 },
  rowCount: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12 },
});

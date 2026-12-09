/**
 * The feed's big captions, as on poddn.com/listen: a few words at a time in large type over the
 * topic glow. Words already said are white, the one being said is picked out, the rest wait in
 * grey. With Reduce Motion the whole phrase is white and phrases simply swap.
 *
 * Line breaking and timing come from @poddn/core (big-captions.ts), the same as the website.
 * Hidden from screen readers, which get the pod's whole transcript as text instead.
 */
import {
  CAPTION_LINE_CHARS, captionAt, captionChunks, captionWidth, needsFallbackFont,
  type BlurbCard, type CaptionChunk, type CaptionSize,
} from '@poddn/core';
import { memo, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { Glass } from '@/components/ui/glass';
import { Icon } from '@/components/ui/icon';
import { colors, fonts } from '@/theme';

export type ShownCaptionSize = Exclude<CaptionSize, 'off'>;

/** The phrases for a pod at a caption size (none when captions are off or there's no transcript). */
export function useCaptionChunks(card: BlurbCard, size: CaptionSize): CaptionChunk[] {
  return useMemo(
    () => (size === 'off' ? [] : captionChunks(card.transcript_segments, { lineChars: CAPTION_LINE_CHARS[size] })),
    [card.transcript_segments, size],
  );
}

/** Type size for the room there is: the website's clamp(27px, 11.8cqw, 46px), and its Large. */
export function captionFontSize(size: ShownCaptionSize, width: number): number {
  return size === 'large'
    ? Math.max(33, Math.min(58, width * 0.144))
    : Math.max(27, Math.min(46, width * 0.118));
}

const lineText = (line: CaptionChunk['lines'][number]) => line.reduce((t, w, i) => t + (i === 0 || w.glue ? '' : ' ') + w.text, '');

export const BigCaption = memo(function BigCaption({
  chunk, word, size, width, idle = false, dimmed = false, still = false,
}: {
  chunk: CaptionChunk;
  /** Index of the word being said, -1 before the phrase starts. */
  word: number;
  size: ShownCaptionSize;
  /** Room across, in points. */
  width: number;
  /** Not started yet: the first phrase, waiting. */
  idle?: boolean;
  /** Paused. */
  dimmed?: boolean;
  /** Reduce Motion: no word sweep. */
  still?: boolean;
}) {
  const lineChars = CAPTION_LINE_CHARS[size];
  const intl = needsFallbackFont(chunk.text);
  // A line wider than the size allows (one very long word) shrinks to fit rather than spilling.
  const widest = Math.max(...chunk.lines.map((l) => captionWidth(lineText(l))));
  const fit = widest > lineChars ? Math.max(0.5, lineChars / widest) : 1;
  const fontSize = Math.round(captionFontSize(size, width) * fit);
  const base = [
    styles.line,
    { fontSize, lineHeight: Math.round(fontSize * (intl ? 1.28 : 1.14)) },
    // Scripts the brand face doesn't cover use the system's own fonts, and may wrap by character.
    intl ? styles.intl : { letterSpacing: -fontSize * 0.028 },
  ];
  let n = -1;
  return (
    <View style={[styles.caption, dimmed && styles.dimmed]} accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      {chunk.lines.map((line, li) => (
        <Text key={li} style={base} numberOfLines={intl ? 2 : 1} adjustsFontSizeToFit={!intl} minimumFontScale={0.5}>
          {line.map((w, wi) => {
            n += 1;
            const state = still ? 'said' : idle ? 'idle' : n < word ? 'said' : n === word ? 'now' : 'next';
            return <Text key={wi} style={styles[state]}>{wi > 0 && !w.glue ? ' ' : ''}{w.text}</Text>;
          })}
        </Text>
      ))}
    </View>
  );
});


/** Under the captions: "Tap for sound" while it's off, and a brief "Sound on" just after. */
export function SoundPill({ on, onPress }: { on: boolean; onPress: () => void }) {
  if (on) {
    return (
      <Animated.View entering={FadeIn.duration(150)} exiting={FadeOut.duration(500)} style={[styles.pill, styles.pillOn]} pointerEvents="none">
        <Icon name="volume" size={19} color={colors.text} />
        <Text style={[styles.pillText, { color: colors.text }]}>Sound on</Text>
      </Animated.View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Tap for sound"
      hitSlop={8}
      style={({ pressed }) => [styles.pill, styles.pillOff, pressed && { transform: [{ scale: 0.97 }] }]}
    >
      <Icon name="mute" size={19} color="#050505" />
      <Text style={styles.pillText}>Tap for sound</Text>
    </Pressable>
  );
}

/** Shows "Sound on" for a moment after the sound comes on. */
export function useJustTurnedOn(silent: boolean, active: boolean): boolean {
  const [just, setJust] = useState(false);
  const [was, setWas] = useState(silent);
  if (was !== silent) {
    setWas(silent);
    if (!silent && active) setJust(true);
  }
  useEffect(() => {
    if (!just) return;
    const t = setTimeout(() => setJust(false), 2000);
    return () => clearTimeout(t);
  }, [just]);
  return just && !silent;
}

/** Top right: sound on or off for the whole feed (remembered on this device). */
export function SoundButton({ on, onPress }: { on: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="switch"
      accessibilityState={{ checked: on }}
      accessibilityLabel="Sound"
      accessibilityHint={on ? 'Turns the sound off and plays pods as captions' : 'Turns the sound on for every pod'}
    >
      {on ? (
        <View style={[styles.speaker, styles.speakerOn]}><Icon name="volume" size={18} color={colors.onAccent} /></View>
      ) : (
        <Glass style={styles.speaker} intensity={30}><Icon name="mute" size={18} /></Glass>
      )}
    </Pressable>
  );
}

/** A pod read with the sound off has finished: its title, Replay, and a nudge to swipe. Nothing moves on by itself. */
export function EndCard({ title, onReplay }: { title: string | null; onReplay: () => void }) {
  return (
    <View style={styles.end}>
      {!!title && <Text style={styles.endQuote}>“{title}”</Text>}
      <Pressable onPress={onReplay} accessibilityRole="button" accessibilityLabel="Replay" hitSlop={8}>
        <Glass style={styles.replay} intensity={35}>
          <Icon name="replay" size={16} />
          <Text style={styles.replayText}>Replay</Text>
        </Glass>
      </Pressable>
      <Text style={styles.endNext}>Swipe for next</Text>
    </View>
  );
}

/** In place of captions: the title, and why there's nothing to read. */
export function CaptionFallback({ title, note }: { title: string | null; note: string | null }) {
  return (
    <View style={styles.end}>
      {!!title && <Text style={styles.endQuote}>“{title}”</Text>}
      {!!note && <Text style={styles.endNext}>{note}</Text>}
    </View>
  );
}

const shadow = { textShadowColor: 'rgba(0,0,0,0.55)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 18 } as const;

const styles = StyleSheet.create({
  caption: { alignSelf: 'stretch', alignItems: 'center' },
  dimmed: { opacity: 0.45 },
  line: { fontFamily: fonts.extrabold, color: colors.text, textAlign: 'center', alignSelf: 'stretch', ...shadow },
  intl: { fontFamily: undefined, fontWeight: '800', letterSpacing: 0 },
  said: { color: '#fff' },
  // 3:1 or better against the darkened background at this size (large bold text).
  next: { color: 'rgba(255,255,255,0.46)' },
  idle: { color: 'rgba(255,255,255,0.7)' },
  now: { color: colors.accentSoft, textShadowColor: 'rgba(17,232,249,0.55)', textShadowOffset: { width: 0, height: 0 }, textShadowRadius: 14 },
  pill: { height: 46, paddingLeft: 16, paddingRight: 20, borderRadius: 23, flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'center' },
  pillOff: { backgroundColor: '#fff', shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 15, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  pillOn: { backgroundColor: 'rgba(0,0,0,0.5)', borderWidth: 1, borderColor: 'rgba(17,232,249,0.6)' },
  pillText: { color: '#050505', fontFamily: fonts.extrabold, fontSize: 15.5 },
  speaker: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  speakerOn: { backgroundColor: colors.accent },
  end: { alignItems: 'center', gap: 14, alignSelf: 'stretch' },
  endQuote: { color: colors.text, fontFamily: fonts.extrabold, fontSize: 26, lineHeight: 31, letterSpacing: -0.5, textAlign: 'center', ...shadow },
  replay: { height: 40, paddingHorizontal: 16, borderRadius: 20, flexDirection: 'row', alignItems: 'center', gap: 8 },
  replayText: { color: colors.text, fontFamily: fonts.bold, fontSize: 14 },
  endNext: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13, textAlign: 'center' },
});

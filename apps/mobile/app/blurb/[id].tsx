/**
 * A pod's own page, laid out like poddn.com/b/[id]: the pod on its glass stage, the transcript
 * (with share and the ⋯ menu) and the conversation (voice replies and comments).
 */
import { formatCount, formatDuration, getTopic, tagLabel, getTag } from '@poddn/core';
import { useQuery } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Conversation, threadKey } from '@/components/conversation';
import { PodCard } from '@/components/feed/pod-card';
import { SpeedPill } from '@/components/feed/speed-pill';
import { VoiceOrb } from '@/components/feed/voice-orb';
import { Aurora } from '@/components/ui/aurora';
import { EmptyState } from '@/components/ui/empty-state';
import { Glass } from '@/components/ui/glass';
import { ScreenHeader } from '@/components/ui/screen-header';
import { SiteIcon } from '@/components/ui/site-icons';
import { useActions } from '@/hooks/use-actions';
import { useHoldToSpeed } from '@/hooks/use-hold-to-speed';
import { useSafety } from '@/hooks/use-safety';
import { getApi } from '@/lib/api';
import { mergeCard, useCardViewOrNull } from '@/lib/card-store';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useSession } from '@/providers/session';
import { colors, fonts } from '@/theme';

export default function BlurbDetail() {
  const { id, autoplay, tab } = useLocalSearchParams<{ id: string; autoplay?: string; tab?: 'voice' | 'comments' }>();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const actions = useActions();
  const safety = useSafety();
  const player = usePlayer();
  const controls = usePlayerControls();
  const { profile } = useSession();
  const api = getApi();

  const blurb = useQuery({ queryKey: ['blurb', id], queryFn: () => api.getBlurb(id) });
  const replies = useQuery({ queryKey: ['replies', id], queryFn: () => api.getReplies(id) });
  const ready = useMemo(() => (replies.data ?? []).filter((r) => !r.status || r.status === 'ready'), [replies.data]);
  const queue = useMemo(() => (blurb.data ? [blurb.data, ...ready] : []), [blurb.data, ready]);
  const key = threadKey(id);
  const view = useCardViewOrNull(blurb.data);
  const [open, setOpen] = useState(false);
  // Hold the orb or the card for 2× (hooks run before the loading/empty returns below).
  const holdOn = !!blurb.data && player.queueKey === key && player.current?.id === blurb.data.id;
  const hold = useHoldToSpeed({ enabled: holdOn, playing: holdOn && player.playing });

  // Conversation mode: the original, then every voice reply, back to back.
  useEffect(() => {
    if (!blurb.data || replies.isLoading || !blurb.data.audio_url) return;
    if (player.queueKey !== key) {
      const alreadyPlaying = player.current?.id === blurb.data.id && player.playing;
      controls.setQueue(key, queue, 0, { autoplay: autoplay === '1' || alreadyPlaying || player.playing, source: 'thread' });
    } else {
      controls.sync(key, queue);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [blurb.data, replies.data]);

  if (blurb.isLoading) {
    return <View style={[styles.root, styles.center]}><ActivityIndicator color={colors.accent} /></View>;
  }
  if (!blurb.data) {
    return (
      <View style={[styles.root, styles.center]}>
        <ScreenHeader overlay />
        <EmptyState icon="waves" title="This pod isn’t available" body="It may have been removed by its author." />
      </View>
    );
  }

  const b = blurb.data;
  const card = view ?? mergeCard(b);
  const active = player.queueKey === key && player.current?.id === b.id;
  const positionMs = active ? player.positionMs : 0;
  const durationMs = active && player.durationMs > 0 ? player.durationMs : b.duration_ms;
  const progress = durationMs > 0 ? positionMs / durationMs : 0;
  const playing = active && player.playing;
  const level = b.waveform[Math.min(b.waveform.length - 1, Math.max(0, Math.floor(progress * b.waveform.length)))] ?? 0;
  const mine = b.viewer.is_author || (!!profile && b.author.id === profile.id);
  const topic = getTopic(b.topic);
  const toggle = () => {
    if (active) controls.toggle();
    else controls.setQueue(key, queue, 0, { autoplay: true, source: 'thread' });
  };
  const { preview, truncated } = transcriptPreview(b.transcript ?? '');

  return (
    <View style={styles.root}>
      <Aurora topic={b.topic} active={false} />
      <ScreenHeader />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]} showsVerticalScrollIndicator={false}>
        {/* The stage: the pod in its own frame, as on the website. */}
        <View style={styles.stage}>
          <Aurora topic={b.topic} active={playing} />
          <View style={styles.stageInner}>
            <Pressable onPress={toggle} {...hold.pressProps} style={styles.orbWrap} accessibilityRole="button" accessibilityLabel={playing ? 'Pause' : 'Play'}>
              <VoiceOrb author={b.author} topic={b.topic} level={level} playing={playing} anonymous={b.is_anonymous && !mine} size={200} />
              <SpeedPill visible={hold.holding} />
            </Pressable>
            <PodCard
              card={b}
              positionMs={positionMs}
              durationMs={durationMs}
              playing={playing}
              onToggle={toggle}
              onSeek={active ? (f) => controls.seek(f * durationMs) : undefined}
              hold={hold.pressProps}
              style={{ alignSelf: 'stretch' }}
            />
          </View>
        </View>

        <Glass style={styles.panel} intensity={40}>
          <View style={styles.panelHead}>
            <Text style={styles.h2}>Transcript</Text>
            <View style={styles.panelTools}>
              <RoundButton label={card.liked ? 'Unlike' : 'Like'} onPress={() => actions.like(b)}>
                <SiteIcon name="heart" size={16} color={card.liked ? colors.accentSoft : colors.text} filled={card.liked} />
              </RoundButton>
              <RoundButton label={card.saved ? 'Unsave' : 'Save'} onPress={() => actions.save(b)}>
                <SiteIcon name="bookmark" size={16} color={card.saved ? colors.warning : colors.text} filled={card.saved} />
              </RoundButton>
              <Pressable onPress={() => actions.share(b)} style={styles.btnGlass} accessibilityRole="button">
                <Text style={styles.btnGlassText}>Share</Text>
              </Pressable>
              <RoundButton label="More options" onPress={() => safety.blurbMenu(b, { onDeleted: () => router.back() })}>
                <SiteIcon name="more" size={16} />
              </RoundButton>
            </View>
          </View>
          <Text style={styles.transcript}>
            {b.transcript ? (open || !truncated ? b.transcript : preview) : 'Transcript is being prepared…'}
          </Text>
          {truncated && (
            <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ marginTop: 8 }}>
              <Text style={styles.link}>{open ? 'Show less' : 'Read more'}</Text>
            </Pressable>
          )}
          {(b.tags?.length ?? 0) > 0 && (
            <View style={styles.tags}>
              {b.tags!.map((t) => (
                <Pressable key={t} onPress={() => router.navigate({ pathname: '/discover', params: { q: getTag(t)?.name ?? t } })} accessibilityRole="link">
                  <Text style={styles.tag}>{tagLabel(t)}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <Text style={styles.facts}>
            {topic ? `${topic.name} · ` : ''}{formatDuration(b.duration_ms)} · {formatCount(b.listen_count)} listens · {formatCount(card.like_count)} likes
          </Text>
        </Glass>

        <Glass style={styles.panel} intensity={40}>
          <Text style={styles.h2}>Conversation</Text>
          <Conversation pod={b} initialTab={tab} />
        </Glass>
      </ScrollView>
    </View>
  );
}

function RoundButton({ label, onPress, children }: { label: string; onPress: () => void; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} style={styles.round} accessibilityRole="button" accessibilityLabel={label} hitSlop={4}>
      {children}
    </Pressable>
  );
}

/** The website's transcript preview: the first couple of sentences (up to ~240 characters). */
function transcriptPreview(text: string, maxSentences = 2, maxChars = 240): { preview: string; truncated: boolean } {
  const t = text.trim().replace(/\s+/g, ' ');
  const sentences = t.match(/[^.!?]+[.!?]+["”’)]*\s*/g) ?? [];
  let preview = sentences.slice(0, maxSentences).join('').trim();
  if (!preview || preview.length > maxChars) {
    preview = t.length > maxChars ? `${t.slice(0, maxChars).replace(/\s+\S*$/, '')}…` : t;
  }
  return { preview, truncated: preview.replace(/…$/, '').length < t.length };
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  content: { paddingHorizontal: 16, paddingTop: 4, gap: 16 },
  stage: {
    borderRadius: 36, overflow: 'hidden', borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: colors.bg,
  },
  stageInner: { alignItems: 'center', gap: 22, paddingTop: 36, paddingHorizontal: 22, paddingBottom: 22 },
  orbWrap: { paddingVertical: 8 },
  panel: { borderRadius: 28, padding: 24 },
  panelHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, marginBottom: 14 },
  h2: { color: colors.text, fontFamily: fonts.bold, fontSize: 18, letterSpacing: -0.18, marginBottom: 14 },
  panelTools: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: -6 },
  round: {
    width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
  },
  btnGlass: {
    height: 34, paddingHorizontal: 14, borderRadius: 999, justifyContent: 'center',
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
  },
  btnGlassText: { color: colors.text, fontFamily: fonts.bold, fontSize: 13 },
  transcript: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 16, lineHeight: 27 },
  link: { color: colors.accentSoft, fontFamily: fonts.semibold, fontSize: 15 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 10, rowGap: 6, marginTop: 14 },
  tag: { color: colors.accentSoft, fontFamily: fonts.bold, fontSize: 14 },
  facts: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13.5, marginTop: 14 },
});

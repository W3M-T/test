/**
 * Hands-free mode — the "glasses first" surface. Assumes the user is NOT looking:
 * the narrator announces each voice, earcons confirm actions, Bluetooth buttons and voice
 * commands drive everything. If they do glance down, it's huge targets and a HUD-style
 * glance card (exactly what a heads-up display on glasses would show).
 */
import { VOICE_HELP, getTopic, toGlanceCard } from '@poddn/core';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Aurora } from '@/components/ui/aurora';
import { Glass } from '@/components/ui/glass';
import { Icon, type IconName } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { Waveform } from '@/components/ui/waveform';
import { useActions } from '@/hooks/use-actions';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { useCardView } from '@/lib/card-store';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useVoice } from '@/providers/voice';
import { colors, fonts } from '@/theme';

export default function HandsFree() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const player = usePlayer();
  const controls = usePlayerControls();
  const voice = useVoice();
  const actions = useActions();

  // Make sure something is queued: fall back to For You.
  const feed = useQuery({
    queryKey: ['hands-free-feed'],
    queryFn: () => getApi().getFeed({ mode: 'for_you', limit: 20 }),
    enabled: player.queue.length === 0,
  });
  useEffect(() => {
    if (player.queue.length === 0 && feed.data?.length) controls.setQueue('hands-free', feed.data, 0, { source: 'glasses' });
  }, [feed.data, player.queue.length, controls]);

  // The unmount cleanup below must see the latest voice state, not the one from the first render.
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  useEffect(() => {
    track('hands_free_open');
    controls.setHandsFree(true);
    return () => {
      controls.setHandsFree(false);
      if (voiceRef.current.alwaysOn) voiceRef.current.setAlwaysOn(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const card = player.current;
  return (
    <View style={styles.root}>
      <Aurora topic={card?.topic ?? null} active={player.playing} />
      <ScreenHeader title="Hands-free" backIcon="close" />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]} showsVerticalScrollIndicator={false}>
        <Text style={styles.lede}>Lock your phone — keep listening. Your glasses or earbuds’ next / previous buttons move through voices.</Text>

        {card ? <NowPlaying /> : <Glass style={styles.hud} intensity={40}><Text style={styles.hudLine2}>Loading voices…</Text></Glass>}

        <View style={styles.transport}>
          <BigButton icon="prev" label="Previous" onPress={controls.previous} />
          <BigButton icon={player.playing ? 'pause' : 'play'} label={player.playing ? 'Pause' : 'Play'} onPress={controls.toggle} primary />
          <BigButton icon="next" label="Next" onPress={controls.next} />
        </View>

        <View style={styles.quick}>
          <QuickButton icon="heart" label="Like" onPress={() => card && actions.like(card, true)} />
          <QuickButton icon="mic" label="Reply" onPress={() => voice.run({ type: 'reply' })} />
          <QuickButton icon="user" label="Follow" onPress={() => card && actions.follow(card.author.id, card.viewer.following, true, card.id)} />
          <QuickButton icon="speaker" label="Who?" onPress={() => voice.run({ type: 'who' })} />
        </View>

        <Pressable
          onPress={() => (voice.listening && !voice.alwaysOn ? voice.stop() : voice.start())}
          style={[styles.talk, voice.listening && styles.talkActive]}
          accessibilityRole="button"
          accessibilityLabel={voice.listening ? 'Listening' : 'Tap to give a voice command'}
        >
          <Icon name={voice.listening ? 'ear' : 'mic'} size={26} color={voice.listening ? colors.onAccent : colors.text} />
          <Text style={[styles.talkText, voice.listening && { color: colors.onAccent }]}>{voice.listening ? (voice.partial ? `“${voice.partial}”` : 'Listening…') : 'Tap and say a command'}</Text>
        </Pressable>
        {!!voice.lastHeard && !voice.listening && <Text style={styles.heard}>Heard: “{voice.lastHeard}”</Text>}

        <Glass style={styles.panel} intensity={30}>
          <View style={styles.panelRow}>
            <Icon name="ear" size={20} color={colors.textSecondary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.panelTitle}>Always listening</Text>
              <Text style={styles.panelSub}>For glasses: no tap needed. Uses more battery.</Text>
            </View>
            <Switch value={voice.alwaysOn} onValueChange={voice.setAlwaysOn} trackColor={{ true: colors.accent, false: 'rgba(255,255,255,0.2)' }} thumbColor="#fff" disabled={!voice.available || !voice.enabled} />
          </View>
          {!voice.available ? (
            <Text style={styles.unavailable}>Speech recognition isn’t available on this device.</Text>
          ) : !voice.enabled ? (
            <Text style={styles.unavailable}>Voice commands are off in Settings.</Text>
          ) : null}
        </Glass>

        <Text style={styles.section}>Say…</Text>
        <View style={styles.help}>
          {VOICE_HELP.map((h) => (
            <View key={h.say} style={styles.helpRow}>
              <Text style={styles.helpSay}>“{h.say}”</Text>
              <Text style={styles.helpDoes}>{h.does}</Text>
            </View>
          ))}
        </View>

        <Pressable onPress={() => router.push('/settings/devices')} style={styles.devices}>
          <Icon name="glasses" size={18} color={colors.accentSoft} />
          <Text style={styles.devicesText}>Pair Alexa, glasses or a VR headset</Text>
          <Icon name="chevron-right" size={18} color={colors.textTertiary} />
        </Pressable>
      </ScrollView>
    </View>
  );
}

function NowPlaying() {
  const player = usePlayer();
  const controls = usePlayerControls();
  const view = useCardView(player.current!);
  const glance = toGlanceCard(view);
  const topic = getTopic(view.topic);
  return (
    <Glass style={styles.hud} intensity={40}>
      <Text style={styles.hudLabel}>{player.narrating ? 'ANNOUNCING' : player.playing ? 'NOW HEARING' : 'PAUSED'} · {player.index + 1}/{player.queue.length}</Text>
      <Text style={styles.hudLine1} numberOfLines={1}>{glance.line1}</Text>
      <Text style={styles.hudLine2} numberOfLines={2}>{glance.line2}</Text>
      <Waveform
        peaks={view.waveform}
        progress={player.durationMs > 0 ? player.positionMs / player.durationMs : 0}
        height={30}
        bars={40}
        onSeek={(f) => controls.seek(f * player.durationMs)}
      />
      <View style={styles.hudMeta}>
        {topic && <Text style={styles.hudMetaText}>{topic.name}</Text>}
        <Text style={styles.hudMetaText}>{view.liked ? '♥ liked' : ''}{view.following ? '  ✓ following' : ''}</Text>
      </View>
    </Glass>
  );
}

function BigButton({ icon, label, onPress, primary }: { icon: IconName; label: string; onPress: () => void; primary?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => ({ transform: [{ scale: pressed ? 0.94 : 1 }] })}>
      <Glass style={[styles.big, primary && styles.bigPrimary]} intensity={40} tint={primary ? 'rgba(8,190,245,0.9)' : undefined}>
        <Icon name={icon} size={primary ? 40 : 30} color={primary ? colors.onAccent : colors.text} filled={icon === 'play' || icon === 'pause'} />
      </Glass>
    </Pressable>
  );
}

function QuickButton({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.quickItem} accessibilityRole="button" accessibilityLabel={label}>
      <Glass style={styles.quickCircle} intensity={30}>
        <Icon name={icon} size={24} />
      </Glass>
      <Text style={styles.quickLabel}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: 18, gap: 18 },
  lede: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  hud: { borderRadius: 26, padding: 18, gap: 8 },
  hudLabel: { color: colors.success, fontFamily: fonts.extrabold, fontSize: 11, letterSpacing: 1.4 },
  hudLine1: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 17 },
  hudLine2: { color: colors.text, fontFamily: fonts.extrabold, fontSize: 26, lineHeight: 32, letterSpacing: -0.4 },
  hudMeta: { flexDirection: 'row', justifyContent: 'space-between' },
  hudMetaText: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 12 },
  transport: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 22, marginTop: 4 },
  big: { width: 76, height: 76, borderRadius: 38, alignItems: 'center', justifyContent: 'center' },
  bigPrimary: { width: 104, height: 104, borderRadius: 52 },
  quick: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8 },
  quickItem: { alignItems: 'center', gap: 6 },
  quickCircle: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  quickLabel: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12 },
  talk: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12, height: 64, borderRadius: 32,
    backgroundColor: 'rgba(8,190,245,0.22)', borderWidth: 1, borderColor: 'rgba(8,190,245,0.55)', paddingHorizontal: 20,
  },
  talkActive: { backgroundColor: colors.accent },
  talkText: { color: '#fff', fontFamily: fonts.bold, fontSize: 16, flexShrink: 1 },
  heard: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13, textAlign: 'center', marginTop: -8 },
  panel: { borderRadius: 20 },
  panelRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  panelTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  panelSub: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, marginTop: 2 },
  unavailable: { color: colors.warning, fontFamily: fonts.medium, fontSize: 12, paddingHorizontal: 14, paddingBottom: 12 },
  section: { color: colors.text, fontFamily: fonts.bold, fontSize: 17 },
  help: { gap: 8 },
  helpRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  helpSay: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  helpDoes: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 14, flexShrink: 1, textAlign: 'right' },
  devices: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 14, borderTopWidth: 1, borderTopColor: colors.border, marginTop: 6 },
  devicesText: { flex: 1, color: colors.text, fontFamily: fonts.semibold, fontSize: 15 },
});

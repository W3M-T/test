/**
 * The recorder. One tap to start, live waveform, format caps (90s by default), then a
 * review step. Fully voice-drivable for glasses: "record" → talk → "done" → "post it".
 * Prefers a Bluetooth mic (your glasses) when one is connected.
 */
import { DEFAULT_RECORD_KIND, KINDS, MIN_BLURB_MS, RECORDABLE_KINDS, recordCapFor, TOPICS, formatDuration, formatRecordClock, meteringToLevel, type BlurbKind, nameOf } from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus,
  useAudioRecorder, useAudioRecorderState, type RecordingOptions,
} from 'expo-audio';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Aurora } from '@/components/ui/aurora';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon } from '@/components/ui/icon';
import { ScreenHeader } from '@/components/ui/screen-header';
import { Waveform } from '@/components/ui/waveform';
import * as Crypto from 'expo-crypto';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { confirm, earcon } from '@/lib/feedback';
import { say } from '@/lib/narrator';
import { usePlayerControls } from '@/providers/player';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';
import { useVoice } from '@/providers/voice';
import { accentGradient, colors, fonts, type } from '@/theme';

const OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 96000,
  sampleRate: 44100,
  isMeteringEnabled: true,
};

type Phase = 'idle' | 'recording' | 'review' | 'posting';
const LIVE_BARS = 46;

export default function Record() {
  const params = useLocalSearchParams<{ replyTo?: string; duet?: string; autostart?: string; handsFree?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const voice = useVoice();
  const controls = usePlayerControls();
  const { settings } = useSettings();
  const api = getApi();
  const handsFree = params.handsFree === '1';

  const parent = useQuery({ queryKey: ['blurb', params.replyTo], queryFn: () => api.getBlurb(params.replyTo!), enabled: !!params.replyTo });

  const recorder = useAudioRecorder(OPTIONS);
  const rec = useAudioRecorderState(recorder, 60);
  const [phase, setPhase] = useState<Phase>('idle');
  const [kind, setKind] = useState<BlurbKind>(DEFAULT_RECORD_KIND);
  const [levels, setLevels] = useState<number[]>([]);
  const [uri, setUri] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState(0);
  const [caption, setCaption] = useState('');
  const [topic, setTopic] = useState<string | null>(null);
  const [anonymous, setAnonymous] = useState(false);
  const [isDuet, setIsDuet] = useState(params.duet === '1');
  const [inputName, setInputName] = useState<string | null>(null);
  const allLevels = useRef<number[]>([]);
  /** One id per recording, reused by every retry of Post so a flaky network can't double-post. */
  const recordingId = useRef<string>(Crypto.randomUUID());
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;
  /** Set synchronously by the first stop() so a second caller can't stop (and upload) twice. */
  const stoppingRef = useRef(false);

  const preview = useAudioPlayer(uri ? { uri } : null);
  const previewStatus = useAudioPlayerStatus(preview);
  const cap = recordCapFor(kind);

  // Live meter → rolling bars.
  useEffect(() => {
    if (phase !== 'recording') return;
    const level = meteringToLevel(rec.metering);
    allLevels.current.push(level);
    setLevels((prev) => [...prev.slice(-(LIVE_BARS - 1)), level]);
    if (rec.durationMillis >= cap) stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec.durationMillis, rec.metering]);

  const start = useCallback(async () => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      toast('Microphone access is needed to record.', 'error');
      return;
    }
    controls.pause();
    await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' });
    await recorder.prepareToRecordAsync();
    // Glasses / earbuds first: use a Bluetooth mic when one is connected.
    if (settings.prefer_bluetooth_mic) {
      try {
        const inputs = recorder.getAvailableInputs();
        const bt = inputs.find((i) => /bluetooth|hfp|headset|glasses/i.test(`${i.type} ${i.name}`));
        if (bt) {
          recorder.setInput(bt.uid);
          setInputName(bt.name);
        } else {
          setInputName(null);
        }
      } catch {
        // Input selection isn't available on every platform.
      }
    }
    allLevels.current = [];
    recordingId.current = Crypto.randomUUID();
    setLevels([]);
    confirm('record-start', 'medium');
    track(params.replyTo ? 'reply_start' : 'record_start', { kind });
    recorder.record();
    setPhase('recording');
  }, [controls, recorder, settings.prefer_bluetooth_mic, toast, kind, params.replyTo]);

  const stop = useCallback(async () => {
    // The cap check, the button and "done" can all call stop at once: claim it before awaiting.
    if (phaseRef.current !== 'recording' || stoppingRef.current) return;
    stoppingRef.current = true;
    // The server rejects anything over the kind's cap, and the meter can overshoot it slightly.
    const ms = Math.min(Math.round(recorder.currentTime * 1000 || rec.durationMillis), cap);
    try {
      await recorder.stop();
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(() => {});
      stoppingRef.current = false;
    }
    earcon('listen-stop');
    if (ms < MIN_BLURB_MS) {
      toast('That was a bit short — try again.', 'error');
      phaseRef.current = 'idle';
      setPhase('idle');
      return;
    }
    setDurationMs(ms);
    setUri(recorder.uri);
    phaseRef.current = 'review';
    setPhase('review');
    if (handsFree) {
      await say('Got it. Say post it to share, or cancel.');
      voice.start();
    }
  }, [recorder, rec.durationMillis, cap, toast, handsFree, voice]);

  const discard = useCallback(() => {
    preview.pause();
    setUri(null);
    setPhase('idle');
    setLevels([]);
    if (handsFree) router.back();
  }, [preview, handsFree, router]);

  const post = useCallback(async () => {
    if (!uri) return;
    preview.pause();
    setPhase('posting');
    try {
      const blurb = await api.publish({
        id: recordingId.current,
        localUri: uri, durationMs: Math.min(Math.round(durationMs), cap), caption: caption.trim() || null, topic, isAnonymous: anonymous,
        parentId: params.replyTo ?? null, isDuet: !!params.replyTo && isDuet, levels: allLevels.current,
      });
      confirm('posted', 'success');
      track('post_success', { reply: !!params.replyTo, anonymous, kind: blurb.kind });
      qc.invalidateQueries({ queryKey: ['profile-blurbs'] });
      qc.invalidateQueries({ queryKey: ['replies'] });
      qc.invalidateQueries({ queryKey: ['feed'] });
      if (blurb.status === 'processing') {
        toast('Posted — polishing your audio…', 'success');
        const unwatch = api.watchBlurb(blurb.id, (status) => {
          if (status === 'ready') {
            toast('Your pod is live 🎙️', 'success');
            qc.invalidateQueries({ queryKey: ['profile-blurbs'] });
            unwatch();
          } else if (status === 'held') {
            toast('Your pod is being reviewed — usually within a day.');
            qc.invalidateQueries({ queryKey: ['profile-blurbs'] });
            unwatch();
          } else if (status === 'removed' || status === 'failed') {
            toast('We couldn’t publish that one.', 'error');
            unwatch();
          }
        });
      } else {
        toast(params.replyTo ? 'Reply posted' : 'Posted', 'success');
      }
      if (handsFree) say('Posted.');
      router.back();
    } catch (e) {
      // The recording and its id are kept, so "Post" again is a safe retry.
      earcon('error');
      track('post_failed', { reply: !!params.replyTo });
      const msg = (e as Error).message;
      toast(/network|fetch/i.test(msg) ? 'No connection — your recording is safe. Tap Post to try again.' : msg, 'error');
      setPhase('review');
    }
  }, [uri, preview, api, durationMs, cap, caption, topic, anonymous, params.replyTo, isDuet, qc, toast, handsFree, router]);

  // Voice: "done" / "post it" / "cancel" are handled here while this screen is open.
  useEffect(() => {
    voice.setInterceptor({
      context: () => ({ recording: phaseRef.current === 'recording', reviewing: phaseRef.current === 'review' }),
      handle: (cmd) => {
        if (cmd.type === 'stop_recording') { stop(); return true; }
        if (cmd.type === 'post' && phaseRef.current === 'review') { post(); return true; }
        if (cmd.type === 'cancel') { phaseRef.current === 'idle' ? router.back() : discard(); return true; }
        if (cmd.type === 'record' && phaseRef.current === 'idle') { start(); return true; }
        if (cmd.type === 'replay' && phaseRef.current === 'review') { preview.seekTo(0); preview.play(); return true; }
        return false;
      },
    });
    return () => voice.setInterceptor(null);
  }, [voice, stop, post, discard, start, router, preview]);

  // Hands-free: start immediately (after a spoken cue so the user knows).
  useEffect(() => {
    if (params.autostart !== '1') return;
    (async () => {
      if (handsFree) await say(params.replyTo ? 'Recording your reply. Say done when you finish.' : 'Recording. Say done when you finish.');
      start();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => () => {
    // Closed mid-recording: stop the mic and hand the audio session back to playback, otherwise the
    // app stays in record mode (earpiece routing, mic indicator on). A stop() already in flight
    // resets the mode itself.
    if (phaseRef.current === 'recording' && !stoppingRef.current) {
      phaseRef.current = 'idle';
      recorder.stop()
        .catch(() => {})
        .finally(() => {
          setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' }).catch(() => {});
        });
    }
  }, [recorder]);

  const elapsed = phase === 'recording' ? rec.durationMillis : durationMs;
  const capProgress = Math.min(1, elapsed / cap);
  const title = params.replyTo ? `Reply to @${parent.data?.author.handle ?? '…'}` : 'Record';

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Aurora topic={topic ?? parent.data?.topic ?? null} active={phase === 'recording'} />
      <ScreenHeader title={title} backIcon="close" />
      {phase === 'idle' || phase === 'recording' ? (
        <View style={[styles.stage, { paddingBottom: insets.bottom + 24 }]}>
          {parent.data && (
            <Glass style={styles.parentCard} intensity={30}>
              <Icon name="reply" size={16} color={colors.textSecondary} />
              <Text style={styles.parentText} numberOfLines={2}>“{parent.data.title}” — {nameOf(parent.data.author, parent.data.is_anonymous)}</Text>
            </Glass>
          )}
          <View style={styles.center}>
            <Text style={styles.clock} accessibilityLabel={`Recorded ${Math.round(elapsed / 1000)} seconds`}>{formatRecordClock(elapsed)}</Text>
            <Text style={styles.capText}>
              {phase === 'recording' ? `${formatDuration(cap - elapsed)} left · ${KINDS[kind].label}` : 'Press record and say what you think.'}
            </Text>
            <LiveBars levels={levels} active={phase === 'recording'} />
            {!!inputName && (
              <View style={styles.inputChip}>
                <Icon name="glasses" size={14} color={colors.success} />
                <Text style={styles.inputText}>Using {inputName}</Text>
              </View>
            )}
          </View>
          {phase === 'idle' && (
            <View style={styles.kinds}>
              {RECORDABLE_KINDS.map((k) => (
                <Pressable key={k} onPress={() => setKind(k)} style={[styles.kind, k === kind && styles.kindActive]} accessibilityRole="radio" accessibilityState={{ checked: k === kind }}>
                  <Text style={[styles.kindText, k === kind && styles.kindTextActive]}>{KINDS[k].label}</Text>
                  <Text style={styles.kindCap}>{formatDuration(recordCapFor(k))}</Text>
                </Pressable>
              ))}
            </View>
          )}
          <RecordButton recording={phase === 'recording'} progress={capProgress} onPress={phase === 'recording' ? stop : start} />
          <Text style={styles.hint}>
            {phase === 'recording' ? 'Tap to stop — or say “done”' : voice.available && voice.enabled ? 'Hands-free: say “record”, then “done”' : 'Tap to record'}
          </Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={[styles.review, { paddingBottom: insets.bottom + 24 }]} keyboardShouldPersistTaps="handled">
          <Animated.View entering={FadeInDown.springify().damping(18)}>
            <Glass style={styles.reviewCard} intensity={40}>
              <View style={styles.reviewTop}>
                <Pressable
                  onPress={() => (previewStatus.playing ? preview.pause() : (previewStatus.didJustFinish && preview.seekTo(0), preview.play()))}
                  style={styles.reviewPlay}
                  accessibilityLabel={previewStatus.playing ? 'Pause preview' : 'Play preview'}
                >
                  <Icon name={previewStatus.playing ? 'pause' : 'play'} size={22} color={colors.onAccent} filled />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Waveform
                    peaks={allLevels.current.length ? allLevels.current : [0.2]}
                    progress={previewStatus.duration > 0 ? previewStatus.currentTime / previewStatus.duration : 0}
                    height={40}
                    bars={44}
                    onSeek={(f) => preview.seekTo(f * (previewStatus.duration || durationMs / 1000))}
                  />
                </View>
                <Text style={styles.reviewTime}>{formatDuration(durationMs)}</Text>
              </View>
            </Glass>
          </Animated.View>

          <Text style={styles.label}>Caption (optional)</Text>
          <Glass style={styles.inputBox} intensity={30}>
            <TextInput
              value={caption}
              onChangeText={setCaption}
              placeholder="Give it a hook — or let us title it from what you said"
              placeholderTextColor={colors.textTertiary}
              style={styles.textInput}
              maxLength={300}
              multiline
            />
          </Glass>

          <Text style={styles.label}>Category</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            <Pressable onPress={() => setTopic(null)} style={[styles.topicChip, topic === null && styles.topicChipActive]}>
              <Icon name="sparkles" size={14} color={topic === null ? colors.onAccent : colors.textSecondary} />
              <Text style={[styles.topicText, topic === null && { color: colors.onAccent }]}>Auto</Text>
            </Pressable>
            {TOPICS.map((t) => (
              <Pressable key={t.slug} onPress={() => setTopic(t.slug)} style={[styles.topicChip, topic === t.slug && styles.topicChipActive]}>
                <Text style={[styles.topicText, topic === t.slug && { color: colors.onAccent }]}>{t.name}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <Glass style={styles.toggles} intensity={30}>
            <View style={styles.toggleRow}>
              <Icon name="incognito" size={20} color={colors.textSecondary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.toggleTitle}>Post anonymously</Text>
                <Text style={styles.toggleSub}>Your name isn’t shown to listeners. Poddn’s moderators (and law enforcement, when legally required) can see who posted. 18+.</Text>
              </View>
              <Switch value={anonymous} onValueChange={setAnonymous} trackColor={{ true: colors.accent, false: 'rgba(255,255,255,0.2)' }} thumbColor="#fff" />
            </View>
            {!!params.replyTo && (
              <View style={[styles.toggleRow, styles.toggleBorder]}>
                <Icon name="waves" size={20} color={colors.textSecondary} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.toggleTitle}>Duet</Text>
                  <Text style={styles.toggleSub}>Also share your reply in the main feed, linked to the original.</Text>
                </View>
                <Switch value={isDuet} onValueChange={setIsDuet} trackColor={{ true: colors.accent, false: 'rgba(255,255,255,0.2)' }} thumbColor="#fff" />
              </View>
            )}
          </Glass>

          <View style={styles.reviewActions}>
            <GradientButton title="Redo" variant="secondary" icon={<Icon name="replay" size={18} />} onPress={discard} style={{ flex: 1 }} />
            <GradientButton title={params.replyTo ? 'Post reply' : 'Post'} icon={<Icon name="send" size={18} color="#fff" />} onPress={post} loading={phase === 'posting'} style={{ flex: 1.4 }} />
          </View>
          <Text style={styles.footnote}>We level your volume, add captions and suggest a title automatically.</Text>
        </ScrollView>
      )}
    </KeyboardAvoidingView>
  );
}

function LiveBars({ levels, active }: { levels: number[]; active: boolean }) {
  const padded = [...new Array(Math.max(0, LIVE_BARS - levels.length)).fill(0.05), ...levels];
  return (
    <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {padded.map((l, i) => (
        <View
          key={i}
          style={{
            width: 3, height: Math.max(4, l * 110), borderRadius: 2,
            backgroundColor: active ? (i > LIVE_BARS - 6 ? colors.accentSoft : colors.accent) : 'rgba(255,255,255,0.18)',
            opacity: active ? 0.35 + (i / LIVE_BARS) * 0.65 : 1,
          }}
        />
      ))}
    </View>
  );
}

function RecordButton({ recording, progress, onPress }: { recording: boolean; progress: number; onPress: () => void }) {
  const pulse = useSharedValue(1);
  useEffect(() => {
    pulse.value = recording ? withRepeat(withTiming(1.12, { duration: 900 }), -1, true) : withTiming(1);
  }, [recording, pulse]);
  const halo = useAnimatedStyle(() => ({ transform: [{ scale: pulse.value }], opacity: recording ? 0.5 : 0.25 }));
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={recording ? 'Stop recording' : 'Start recording'} style={styles.recordWrap}>
      <Animated.View style={[styles.halo, halo]} />
      <LinearGradient colors={accentGradient} style={styles.ring} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}>
        <View style={styles.ringInner}>
          {recording ? (
            <Animated.View entering={FadeIn}>
              <LinearGradient colors={accentGradient} style={styles.stopSquare} />
            </Animated.View>
          ) : (
            <LinearGradient colors={accentGradient} style={styles.recDot}>
              <Icon name="mic" size={34} color={colors.onAccent} strokeWidth={2.4} />
            </LinearGradient>
          )}
        </View>
      </LinearGradient>
      {recording && <Text style={styles.capPct}>{Math.round(progress * 100)}%</Text>}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 20 },
  parentCard: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, padding: 12, alignSelf: 'stretch' },
  parentText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 14, flex: 1 },
  center: { alignItems: 'center', gap: 10, flex: 1, justifyContent: 'center' },
  clock: { color: colors.text, fontFamily: fonts.bold, fontSize: 40, letterSpacing: 1, fontVariant: ['tabular-nums'] },
  capText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 14 },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 120, marginTop: 24 },
  inputChip: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(61,220,151,0.12)' },
  inputText: { color: colors.success, fontFamily: fonts.semibold, fontSize: 12 },
  kinds: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginBottom: 18 },
  kind: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: colors.border, alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.04)' },
  kindActive: { borderColor: colors.accent, backgroundColor: 'rgba(8,190,245,0.14)' },
  kindText: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 12 },
  kindTextActive: { color: colors.text },
  kindCap: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 11, marginTop: 1 },
  recordWrap: { alignItems: 'center', justifyContent: 'center', width: 120, height: 120 },
  halo: { position: 'absolute', width: 120, height: 120, borderRadius: 60, backgroundColor: colors.accent },
  ring: { width: 96, height: 96, borderRadius: 48, padding: 5 },
  ringInner: { flex: 1, borderRadius: 43, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
  stopSquare: { width: 32, height: 32, borderRadius: 8 },
  recDot: { width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center' },
  capPct: { position: 'absolute', bottom: -18, color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 11 },
  hint: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 13, marginTop: 22 },
  review: { paddingHorizontal: 16, gap: 12, paddingTop: 8 },
  reviewCard: { borderRadius: 24, padding: 14 },
  reviewTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  reviewPlay: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', paddingLeft: 3 },
  reviewTime: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
  label: { ...type.micro, color: colors.textSecondary, textTransform: 'uppercase', marginTop: 8 },
  inputBox: { borderRadius: 18, paddingHorizontal: 14, paddingVertical: 10 },
  textInput: { color: colors.text, fontFamily: fonts.medium, fontSize: 16, minHeight: 48, textAlignVertical: 'top' },
  topicChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: 'rgba(255,255,255,0.05)' },
  topicChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  topicText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 14 },
  toggles: { borderRadius: 20, marginTop: 8 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  toggleBorder: { borderTopWidth: 1, borderTopColor: colors.border },
  toggleTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  toggleSub: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, lineHeight: 16, marginTop: 2 },
  reviewActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  footnote: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 12, textAlign: 'center', marginTop: 4 },
});

/**
 * The recorder, laid out like poddn.com/record: one glass card that says what to do, the big
 * mic, the clock against the 3:00 limit; then "Sound good?" with caption, category, tags and
 * anonymous posting; then "Got it. Almost live." Replies are capped at a minute, as on the web.
 * App extras: a live meter, a waveform you can scrub when listening back, a Bluetooth mic (your
 * glasses) when one is connected, and voice control: "record" → talk → "done" → "post it".
 */
import {
  anonNote, getTopic, MAX_BLURB_MS, MAX_BLURB_MINUTES, MAX_TAGS, MIN_BLURB_MS, REPLY_MAX_MS, TAGS, TOPICS,
  formatDuration, meteringToLevel, nameOf,
} from '@poddn/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  getRecordingPermissionsAsync, RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus,
  useAudioRecorder, type RecordingOptions,
} from 'expo-audio';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
} from 'react-native';
import Animated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Aurora } from '@/components/ui/aurora';
import { Glass } from '@/components/ui/glass';
import { GradientButton } from '@/components/ui/gradient-button';
import { Icon } from '@/components/ui/icon';
import { SiteIcon } from '@/components/ui/site-icons';
import { ScreenHeader } from '@/components/ui/screen-header';
import { Waveform } from '@/components/ui/waveform';
import * as Crypto from 'expo-crypto';
import { getApi } from '@/lib/api';
import { track } from '@/lib/analytics';
import { confirm, earcon, haptic } from '@/lib/feedback';
import { hush, say } from '@/lib/narrator';
import { usePlayer, usePlayerControls } from '@/providers/player';
import { useSettings } from '@/providers/settings';
import { useToast } from '@/providers/toast';
import { useVoice } from '@/providers/voice';
import { accentGradient, colors, fonts } from '@/theme';

const OPTIONS: RecordingOptions = {
  ...RecordingPresets.HIGH_QUALITY,
  numberOfChannels: 1,
  bitRate: 96000,
  sampleRate: 44100,
  isMeteringEnabled: true,
};

/**
 * 'starting': tapped, recording is being started. It looks like recording from the first frame
 * (red stop button, meter, clock at zero); the clock runs once the mic is really capturing.
 */
type Phase = 'idle' | 'starting' | 'recording' | 'review' | 'posting' | 'posted';
const RECORD_MODE = { allowsRecording: true, playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' } as const;
const PLAYBACK_MODE = { allowsRecording: false, playsInSilentMode: true, shouldPlayInBackground: true, interruptionMode: 'doNotMix' } as const;
const LIVE_BARS = 40;
/** How often the meter (and the cap) is read while recording. */
const METER_MS = 60;
/**
 * Pausing or finishing any player makes expo-audio switch the phone's audio session off 100 ms
 * later unless something is playing or recording by then. The mic is only opened after that has
 * passed, so a session opened for recording isn't switched off under it.
 */
const SETTLE_MS = 160;
/** Idle time before the mic is opened ahead of the tap (covers SETTLE_MS and the stop chime). */
const WARM_DELAY_MS = 300;
/** Only when starting takes longer than this does the screen say the mic is still opening. */
const SLOW_START_MS = 350;

const now = () => globalThis.performance?.now?.() ?? Date.now();
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
/** Lets the frame with the new state reach the screen before the JS thread is held up. */
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
const CAPTION_MAX = 300;
/** The website's live-recording red. */
const LIVE_RED = '#ff4d5e';

export default function Record() {
  const params = useLocalSearchParams<{ replyTo?: string; duet?: string; autostart?: string; handsFree?: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const qc = useQueryClient();
  const voice = useVoice();
  const controls = usePlayerControls();
  const player = usePlayer();
  const { settings } = useSettings();
  const api = getApi();
  const handsFree = params.handsFree === '1';

  const parent = useQuery({ queryKey: ['blurb', params.replyTo], queryFn: () => api.getBlurb(params.replyTo!), enabled: !!params.replyTo });

  const recorder = useAudioRecorder(OPTIONS);
  const [phase, setPhase] = useState<Phase>('idle');
  /** Starting is taking long enough (first permission, a Bluetooth mic) to say so. */
  const [slowStart, setSlowStart] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const [uri, setUri] = useState<string | null>(null);
  const [durationMs, setDurationMs] = useState(0);
  const [caption, setCaption] = useState('');
  const [topic, setTopic] = useState<string | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [moreTags, setMoreTags] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [posted, setPosted] = useState<{ anonymous: boolean; live: boolean } | null>(null);
  const [isDuet, setIsDuet] = useState(params.duet === '1');
  const [inputName, setInputName] = useState<string | null>(null);
  const allLevels = useRef<number[]>([]);
  /** One id per recording, reused by every retry of Post so a flaky network can't double-post. */
  const recordingId = useRef<string>(Crypto.randomUUID());
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;
  /** Set synchronously by the first stop() so a second caller can't stop (and upload) twice. */
  const stoppingRef = useRef(false);
  /**
   * The mic, opened ahead of the tap: switching the phone's audio to recording and preparing a file
   * takes up to a second or two, so it happens while the screen sits idle and the tap only has to
   * start recording. `ready` is true once prepared; `busy` is the preparation in flight.
   */
  const micRef = useRef<{ ready: boolean; busy: Promise<void> | null }>({ ready: false, busy: null });
  /**
   * The clock on screen: a local monotonic clock started the moment recording begins, so it moves
   * on every frame instead of waiting for a status poll. The meter loop keeps it in step with the
   * recorder's own duration (a phone call pauses the recorder, for one). `held` is what it shows
   * while it isn't running.
   */
  const clockRef = useRef({ startedAt: 0, running: false, held: 0 });
  /** Mic access is known to be granted, so a tap needs no permission round-trip. */
  const permRef = useRef(false);
  /** A start() is in flight (it may be waiting on the permission prompt while the phase is still idle). */
  const startBusyRef = useRef(false);
  const aliveRef = useRef(true);
  /** The feed was playing when the recorder opened and was paused for it; resumed if nothing gets recorded. */
  const resumeFeedRef = useRef(false);
  const playingRef = useRef(player.playing);
  playingRef.current = player.playing;
  const controlsRef = useRef(controls);
  controlsRef.current = controls;

  const preview = useAudioPlayer(uri ? { uri } : null);
  const previewStatus = useAudioPlayerStatus(preview);
  // Same limits as the website: a pod up to 3:00, a voice reply up to a minute.
  const cap = params.replyTo ? REPLY_MAX_MS : MAX_BLURB_MS;

  // Whether anonymous posting is open to this account, checked each time a take is ready.
  const anonStatus = useQuery({
    queryKey: ['anon-status'], queryFn: () => api.getAnonymousStatus(), enabled: phase === 'review', staleTime: 0, gcTime: 0,
  });
  const anonState = anonStatus.isFetching && anonStatus.data === undefined ? undefined : (anonStatus.data ?? null);
  const anonAllowed = !!anonState?.allowed;
  useEffect(() => {
    if (anonState && !anonState.allowed) setAnonymous(false);
  }, [anonState]);
  const toggleTag = (slug: string) =>
    setTags((cur) => (cur.includes(slug) ? cur.filter((t) => t !== slug) : cur.length >= MAX_TAGS ? cur : [...cur, slug]));

  const readClock = useCallback(() => {
    const c = clockRef.current;
    return Math.min(c.running ? now() - c.startedAt : c.held, cap);
  }, [cap]);

  /** Record mode on, a fresh file prepared, and the Bluetooth mic picked when that's the setting. */
  const openMic = useCallback(() => {
    const mic = micRef.current;
    if (mic.ready) return Promise.resolve();
    if (mic.busy) return mic.busy;
    mic.busy = (async () => {
      await setAudioModeAsync(RECORD_MODE);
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
      mic.ready = true;
    })().finally(() => { mic.busy = null; });
    return mic.busy;
  }, [recorder, settings.prefer_bluetooth_mic]);

  // Opening the recorder means you're about to talk: pause the feed now, so the phone's audio can
  // be switched to recording before the tap instead of after it. (Voice-started recordings pause
  // it in start().)
  useEffect(() => {
    if (params.autostart === '1' || !playingRef.current) return;
    resumeFeedRef.current = true;
    controlsRef.current.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Open the mic ahead of the tap while the screen waits: only once mic access was already given
  // (never a prompt here), only when nothing is playing, and only after the audio has settled
  // (the feed just paused, or the stop chime of a take that was too short).
  useEffect(() => {
    if (phase !== 'idle' || params.autostart === '1' || player.playing) return;
    let live = true;
    const timer = setTimeout(() => {
      void getRecordingPermissionsAsync()
        .then((perm) => {
          if (!live || !perm.granted) return;
          permRef.current = true;
          if (phaseRef.current === 'idle' && !startBusyRef.current) return openMic();
        })
        .catch(() => { /* the tap opens it the slow way */ });
    }, WARM_DELAY_MS);
    return () => { live = false; clearTimeout(timer); };
  }, [phase, params.autostart, player.playing, openMic]);

  /**
   * `cue`: play the start chime. Only for recordings started by voice, where the screen may not be
   * looked at; a tap is answered by the buzz and the button, and a chime from the phone's speaker
   * would land in the first moment of the recording.
   */
  const start = useCallback(async (cue = false) => {
    if (phaseRef.current !== 'idle' || startBusyRef.current) return;
    startBusyRef.current = true;
    haptic('medium');
    let slowTimer: ReturnType<typeof setTimeout> | undefined;
    const gone = () => !aliveRef.current || phaseRef.current !== 'starting';
    try {
      if (!permRef.current) {
        const perm = await requestRecordingPermissionsAsync();
        if (!aliveRef.current) return;
        if (!perm.granted) {
          toast('Microphone access is needed to record.', 'error');
          return;
        }
        permRef.current = true;
      }
      // From here the screen shows recording: red stop button, meter, clock at zero.
      phaseRef.current = 'starting';
      setPhase('starting');
      slowTimer = setTimeout(() => setSlowStart(true), SLOW_START_MS);
      resumeFeedRef.current = false;
      clockRef.current = { startedAt: 0, running: false, held: 0 };
      allLevels.current = [];
      recordingId.current = Crypto.randomUUID();
      setLevels([]);
      if (playingRef.current) {
        controlsRef.current.pause();
        await sleep(SETTLE_MS);
      } else {
        hush();
        // Starting the recorder holds the JS thread for a moment: let the recording state paint first.
        await nextFrame();
      }
      if (gone()) return;
      if (!micRef.current.ready) {
        await openMic();
        if (gone()) return;
      }
      if (cue) earcon('record-start');
      // The mic opened ahead of time can have been taken back since (voice commands, another
      // sound ending): if the recorder didn't really start, open it again and start once more.
      let started = false;
      try {
        recorder.record();
        started = recorder.isRecording;
      } catch {
        started = false;
      }
      if (!started) {
        micRef.current.ready = false;
        await openMic();
        if (gone()) return;
        recorder.record();
      }
      clockRef.current = { startedAt: now(), running: true, held: 0 };
      micRef.current.ready = false; // this file is used; the next take prepares a new one
      track(params.replyTo ? 'reply_start' : 'record_start');
      phaseRef.current = 'recording';
      setPhase('recording');
    } catch {
      micRef.current.ready = false;
      if (aliveRef.current) {
        toast('Couldn’t open the microphone. Try again.', 'error');
        phaseRef.current = 'idle';
        setPhase('idle');
      }
    } finally {
      clearTimeout(slowTimer);
      setSlowStart(false);
      startBusyRef.current = false;
    }
  }, [recorder, openMic, toast, params.replyTo]);

  const stop = useCallback(async () => {
    // The cap check, the button and "done" can all call stop at once: claim it before awaiting.
    if (phaseRef.current !== 'recording' || stoppingRef.current) return;
    stoppingRef.current = true;
    // The server rejects anything over the kind's cap, and the meter can overshoot it slightly.
    // The length of the audio itself, as the recorder counts it; the screen clock is the fallback.
    const ms = Math.min(Math.round(recorder.currentTime * 1000 || readClock()), cap);
    clockRef.current = { startedAt: 0, running: false, held: ms };
    try {
      await recorder.stop();
    } finally {
      await setAudioModeAsync(PLAYBACK_MODE).catch(() => {});
      stoppingRef.current = false;
    }
    earcon('listen-stop');
    if (ms < MIN_BLURB_MS) {
      clockRef.current.held = 0;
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
  }, [recorder, readClock, cap, toast, handsFree, voice]);
  const stopRef = useRef(stop);
  stopRef.current = stop;

  // While recording: the live meter → rolling bars, the cap, and the clock kept in step with the
  // recorder. Nothing is polled while the screen is idle or in review.
  useEffect(() => {
    if (phase !== 'recording') return;
    const read = () => {
      let status;
      try {
        status = recorder.getStatus();
      } catch {
        return;
      }
      const level = meteringToLevel(status.metering);
      allLevels.current.push(level);
      setLevels((prev) => [...prev.slice(-(LIVE_BARS - 1)), level]);
      const c = clockRef.current;
      if (status.isRecording) {
        const local = now() - c.startedAt;
        if (!c.running || Math.abs(status.durationMillis - local) > 150) c.startedAt = now() - status.durationMillis;
        c.running = true;
      } else if (c.running && !stoppingRef.current) {
        // Paused by the system (a call, Siri): hold the clock where the recorder is.
        c.held = status.durationMillis > 0 ? status.durationMillis : now() - c.startedAt;
        c.running = false;
      }
      // Nothing else should be heard (or recorded) over a take.
      if (status.isRecording && playingRef.current) controlsRef.current.pause();
      if (status.isRecording && status.durationMillis >= cap) stopRef.current();
    };
    read();
    const timer = setInterval(read, METER_MS);
    return () => clearInterval(timer);
  }, [phase, recorder, cap]);

  const discard = useCallback(() => {
    preview.pause();
    setUri(null);
    clockRef.current = { startedAt: 0, running: false, held: 0 };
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
        localUri: uri, durationMs: Math.min(Math.round(durationMs), cap), caption: caption.trim() || null, topic, tags,
        isAnonymous: anonymous && anonAllowed,
        parentId: params.replyTo ?? null, isDuet: !!params.replyTo && isDuet, levels: allLevels.current,
      });
      confirm('posted', 'success');
      track('post_success', { reply: !!params.replyTo, anonymous: blurb.is_anonymous, kind: blurb.kind });
      qc.invalidateQueries({ queryKey: ['profile-blurbs'] });
      qc.invalidateQueries({ queryKey: ['replies'] });
      qc.invalidateQueries({ queryKey: ['feed'] });
      // A new pod gets the website's "Got it. Almost live." card; a reply goes back to the conversation.
      const showCard = !params.replyTo && !handsFree;
      if (blurb.status === 'processing') {
        if (!showCard) toast('Posted — polishing your audio…', 'success');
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
      } else if (!showCard) {
        toast(params.replyTo ? 'Reply posted' : 'Posted', 'success');
      }
      if (handsFree) say('Posted.');
      if (showCard) {
        setPosted({ anonymous: blurb.is_anonymous, live: blurb.status === 'ready' });
        setPhase('posted');
      } else {
        router.back();
      }
    } catch (e) {
      // The recording and its id are kept, so "Post" again is a safe retry.
      earcon('error');
      track('post_failed', { reply: !!params.replyTo });
      const msg = (e as Error).message;
      toast(/network|fetch/i.test(msg) ? 'No connection — your recording is safe. Tap Post to try again.' : msg, 'error');
      setPhase('review');
    }
  }, [uri, preview, api, durationMs, cap, caption, topic, tags, anonymous, anonAllowed, params.replyTo, isDuet, qc, toast, handsFree, router]);

  // Voice: "done" / "post it" / "cancel" are handled here while this screen is open.
  useEffect(() => {
    voice.setInterceptor({
      context: () => ({ recording: phaseRef.current === 'recording', reviewing: phaseRef.current === 'review' }),
      handle: (cmd) => {
        if (cmd.type === 'stop_recording') { stop(); return true; }
        if (cmd.type === 'post' && phaseRef.current === 'review') { post(); return true; }
        if (cmd.type === 'cancel') { phaseRef.current === 'idle' ? router.back() : discard(); return true; }
        if (cmd.type === 'record' && phaseRef.current === 'idle') { start(true); return true; }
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
      start(true);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      // Back to playback mode, then the feed picks up again if it was only paused for a recording
      // that never happened.
      const restore = () => setAudioModeAsync(PLAYBACK_MODE).catch(() => {}).then(() => {
        if (resumeFeedRef.current) controlsRef.current.play();
      });
      // Closed mid-recording: stop the mic and hand the audio session back to playback, otherwise the
      // app stays in record mode (earpiece routing, mic indicator on). A stop() already in flight
      // resets the mode itself.
      if (phaseRef.current === 'recording' && !stoppingRef.current) {
        phaseRef.current = 'idle';
        recorder.stop().catch(() => {}).finally(restore);
      } else if (phaseRef.current === 'idle' || phaseRef.current === 'starting') {
        // Opened ahead of time (or mid-open) and never used: back to playback mode.
        phaseRef.current = 'idle';
        const mic = micRef.current;
        if (mic.ready || mic.busy) void Promise.resolve(mic.busy).catch(() => {}).then(restore);
        else if (resumeFeedRef.current) controlsRef.current.play();
      }
    };
  }, [recorder]);

  /** After posting: start fresh. */
  const another = () => {
    setCaption('');
    setTopic(null);
    setTags([]);
    setMoreTags(false);
    setAnonymous(false);
    setPosted(null);
    discard();
  };

  const recording = phase === 'recording';
  const starting = phase === 'starting';
  /** Tapped: everything on screen is in its recording state from this frame on. */
  const live = recording || starting;
  /** The one case that reads differently: the mic is taking a while to open. */
  const opening = starting && slowStart;
  const level = recording ? (levels[levels.length - 1] ?? 0) : 0;
  const reviewing = phase === 'review' || phase === 'posting';
  const postingNow = phase === 'posting';

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <Aurora topic={topic ?? parent.data?.topic ?? null} active={live} />
      <ScreenHeader title={params.replyTo ? `Reply to @${parent.data?.author.handle ?? '…'}` : undefined} backIcon="close" />
      <ScrollView
        contentContainerStyle={[styles.scroll, !reviewing && styles.scrollCenter, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
      >
        {parent.data && !posted && (
          <Glass style={styles.parentCard} intensity={30}>
            <Icon name="reply" size={16} color={colors.textSecondary} />
            <Text style={styles.parentText} numberOfLines={2}>“{parent.data.title}” — {nameOf(parent.data.author, parent.data.is_anonymous)}</Text>
          </Glass>
        )}

        {phase === 'posted' && posted ? (
          <Animated.View entering={FadeInDown.springify().damping(18)}>
            <Glass style={styles.card} intensity={40}>
              <Text style={styles.eyebrow}>{posted.anonymous ? 'Posted anonymously' : 'Posted'}</Text>
              <Text style={styles.h1}>{posted.live ? 'It’s live.' : 'Got it. Almost live.'}</Text>
              <Text style={styles.muted}>
                {posted.live
                  ? 'Your pod is playing for listeners now.'
                  : 'We’re cleaning up the audio and checking it against the community guidelines. It goes live as soon as that’s done.'}
                {posted.anonymous ? ' It shows as Anonymous. Only you can see it’s yours, on your own profile.' : posted.live ? '' : ' Your profile shows where it’s at.'}
              </Text>
              <GradientButton title={posted.live ? 'See it on your profile' : 'See its status'} onPress={() => router.navigate('/me')} />
              <GlassButton title="Record another" onPress={another} />
              <GlassButton title="Back to listening" onPress={() => router.back()} />
            </Glass>
          </Animated.View>
        ) : reviewing ? (
          <Animated.View entering={FadeInDown.springify().damping(18)}>
            <Glass style={styles.card} intensity={40}>
              <Text style={styles.eyebrow}>Listen back · {formatDuration(durationMs)}</Text>
              <Text style={styles.h1}>Sound good?</Text>

              <View style={styles.player}>
                <Pressable
                  onPress={() => (previewStatus.playing ? preview.pause() : (previewStatus.didJustFinish && preview.seekTo(0), preview.play()))}
                  style={styles.playerBtn}
                  accessibilityRole="button"
                  accessibilityLabel={previewStatus.playing ? 'Pause' : 'Play it back'}
                >
                  <Icon name={previewStatus.playing ? 'pause' : 'play'} size={18} color={colors.onAccent} filled />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Waveform
                    peaks={allLevels.current.length ? allLevels.current : [0.2]}
                    progress={previewStatus.duration > 0 ? previewStatus.currentTime / previewStatus.duration : 0}
                    height={34}
                    bars={40}
                    onSeek={(f) => preview.seekTo(f * (previewStatus.duration || durationMs / 1000))}
                  />
                </View>
                <Text style={styles.playerTime}>{formatDuration(durationMs)}</Text>
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Caption <Text style={styles.faint}>(optional)</Text></Text>
                <TextInput
                  value={caption}
                  onChangeText={setCaption}
                  placeholder="What’s it about?"
                  placeholderTextColor={colors.textTertiary}
                  style={styles.input}
                  maxLength={CAPTION_MAX}
                  multiline
                  editable={!postingNow}
                  accessibilityLabel="Caption"
                />
                <Text style={styles.note}>{caption.length}/{CAPTION_MAX}</Text>
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Category <Text style={styles.faint}>(optional)</Text></Text>
                <View style={styles.chips}>
                  {TOPICS.map((t) => (
                    <Chip key={t.slug} label={t.name} on={topic === t.slug} disabled={postingNow} onPress={() => setTopic((cur) => (cur === t.slug ? null : t.slug))} />
                  ))}
                </View>
                <Text style={styles.note}>{getTopic(topic)?.hint ?? 'Pick one, or Poddn will pick for you.'}</Text>
              </View>

              <View style={styles.field}>
                <Text style={styles.label}>Tags <Text style={styles.faint}>(optional, up to {MAX_TAGS})</Text></Text>
                <View style={styles.chips}>
                  {TAGS.filter((t) => moreTags || t.parent || tags.includes(t.slug)).map((t) => {
                    const on = tags.includes(t.slug);
                    return (
                      <Chip key={t.slug} label={`#${t.name}`} on={on} disabled={postingNow || (!on && tags.length >= MAX_TAGS)} onPress={() => toggleTag(t.slug)} />
                    );
                  })}
                  {!moreTags && <Chip label="More tags" dashed disabled={postingNow} onPress={() => setMoreTags(true)} />}
                </View>
                <Text style={styles.note} accessibilityLiveRegion="polite">
                  {tags.length ? `${tags.length} of ${MAX_TAGS} picked` : 'None picked? Poddn adds a few that fit.'}
                </Text>
              </View>

              <View style={[styles.toggleRow, !anonAllowed && styles.locked]}>
                <View style={styles.toggleHead}>
                  <Switch
                    value={anonymous}
                    onValueChange={setAnonymous}
                    disabled={postingNow || !anonAllowed}
                    trackColor={{ true: colors.accent, false: 'rgba(255,255,255,0.2)' }}
                    thumbColor="#fff"
                    accessibilityLabel="Post anonymously"
                  />
                  <Text style={styles.toggleTitle}>Post anonymously</Text>
                </View>
                <Text style={styles.toggleNote}>{anonNote(anonState)}</Text>
              </View>

              {!!params.replyTo && (
                <View style={styles.toggleRow}>
                  <View style={styles.toggleHead}>
                    <Switch value={isDuet} onValueChange={setIsDuet} disabled={postingNow} trackColor={{ true: colors.accent, false: 'rgba(255,255,255,0.2)' }} thumbColor="#fff" accessibilityLabel="Duet" />
                    <Text style={styles.toggleTitle}>Duet</Text>
                  </View>
                  <Text style={styles.toggleNote}>Also share your reply in the main feed, linked to the original.</Text>
                </View>
              )}

              <GradientButton title={postingNow ? 'Posting…' : params.replyTo ? 'Post reply' : 'Post'} onPress={post} loading={postingNow} disabled={postingNow} />
              <GlassButton title="Record again" onPress={discard} disabled={postingNow} />
            </Glass>
          </Animated.View>
        ) : (
          <Glass style={[styles.card, styles.stage]} intensity={40}>
            <Text style={styles.eyebrow}>{opening ? 'Starting…' : live ? '● Recording' : params.replyTo ? 'Reply with your voice' : 'Record a pod'}</Text>
            <Text style={[styles.h1, styles.center]}>{opening ? 'Opening the mic…' : live ? 'Go on, say it.' : 'Say what’s on your mind.'}</Text>
            <RecordButton live={live} busy={starting} level={level} onPress={() => { if (recording) stop(); else start(); }} />
            {live && <LiveBars levels={levels} />}
            <RecordClock live={live} read={readClock} cap={cap} />
            <Text style={[styles.muted, styles.center, styles.hint]}>
              {opening
                ? 'Start talking when the clock moves.'
                : live
                  ? 'Tap to stop. You’ll hear it back before it posts.'
                  : params.replyTo
                    ? 'Tap the mic and talk. Up to a minute.'
                    : `Tap the mic and talk. A quick thought or a full take, up to ${MAX_BLURB_MINUTES} minutes.`}
            </Text>
            {!!inputName && (
              <View style={styles.inputChip}>
                <Icon name="glasses" size={14} color={colors.success} />
                <Text style={styles.inputText}>Using {inputName}</Text>
              </View>
            )}
            {voice.available && voice.enabled && (
              <Text style={[styles.faint, styles.center]}>{recording ? 'Or say “done”.' : 'Hands-free: say “record”, then “done”.'}</Text>
            )}
          </Glass>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Chip({ label, on, dashed, disabled, onPress }: { label: string; on?: boolean; dashed?: boolean; disabled?: boolean; onPress: () => void }) {
  const inner = <Text style={[styles.chipText, on && styles.chipTextOn]}>{label}</Text>;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: !!on, disabled: !!disabled }}
      style={[disabled && !on && { opacity: 0.45 }]}
    >
      {on ? (
        <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={[styles.chip, styles.chipOn]}>{inner}</LinearGradient>
      ) : (
        <View style={[styles.chip, dashed && styles.chipDashed]}>{inner}</View>
      )}
    </Pressable>
  );
}

function GlassButton({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [styles.glassBtn, pressed && { opacity: 0.8 }, disabled && { opacity: 0.45 }]}>
      <Text style={styles.glassBtnText}>{title}</Text>
    </Pressable>
  );
}

/** The app's extra: a live meter of what the mic hears. */
function LiveBars({ levels }: { levels: number[] }) {
  const padded = [...new Array(Math.max(0, LIVE_BARS - levels.length)).fill(0.05), ...levels];
  return (
    <View style={styles.bars} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {padded.map((l, i) => (
        <View
          key={i}
          style={{ width: 3, height: Math.max(3, l * 36), borderRadius: 2, backgroundColor: LIVE_RED, opacity: 0.3 + (i / LIVE_BARS) * 0.7 }}
        />
      ))}
    </View>
  );
}

/**
 * The clock. While live it reads the recording clock on every frame and redraws on each tenth of
 * a second, so it is seen moving from the first moment rather than a second in.
 */
function RecordClock({ live, read, cap }: { live: boolean; read: () => number; cap: number }) {
  const [ms, setMs] = useState(read);
  useEffect(() => {
    setMs(read());
    if (!live) return;
    let frame = 0;
    const tick = () => {
      const t = read();
      setMs((prev) => (Math.floor(prev / 100) === Math.floor(t / 100) ? prev : t));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [live, read]);
  return (
    <Text style={styles.clock} accessibilityLabel={`Recorded ${Math.floor(ms / 1000)} seconds of ${formatDuration(cap)}`}>
      {formatDuration(ms)}
      {live && <Text style={styles.clockTenth}>.{Math.floor((ms % 1000) / 100)}</Text>}
      <Text style={styles.clockCap}> / {formatDuration(cap)}</Text>
    </Text>
  );
}

/**
 * The website's big round button: the gradient mic, red with a stop square while recording, its
 * glow following your voice. `busy`: recording is still starting, so a second tap does nothing yet.
 */
function RecordButton({ live, busy, level, onPress }: { live: boolean; busy: boolean; level: number; onPress: () => void }) {
  const lvl = useSharedValue(0);
  useEffect(() => {
    lvl.value = withTiming(level, { duration: 80 });
  }, [level, lvl]);
  const halo = useAnimatedStyle(() => ({ transform: [{ scale: 1 + lvl.value * 0.4 }] }));
  return (
    <Pressable onPress={onPress} disabled={busy} accessibilityRole="button" accessibilityLabel={live ? 'Stop recording' : 'Start recording'} accessibilityState={{ busy }} style={styles.recWrap}>
      <Animated.View style={[styles.recHalo, { backgroundColor: live ? 'rgba(255,77,94,0.22)' : 'rgba(17,232,249,0.18)' }, halo]} />
      {live ? (
        <Animated.View entering={FadeIn.duration(90)} style={[styles.recBtn, styles.recLive]}>
          <View style={styles.recStop} />
        </Animated.View>
      ) : (
        <LinearGradient colors={accentGradient} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={styles.recBtn}>
          <SiteIcon name="mic" size={40} color={colors.onAccent} />
        </LinearGradient>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  scroll: { flexGrow: 1, paddingHorizontal: 16, paddingTop: 8, gap: 14 },
  scrollCenter: { justifyContent: 'center' },
  parentCard: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 18, padding: 12 },
  parentText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 14, flex: 1 },
  card: { borderRadius: 28, paddingVertical: 28, paddingHorizontal: 22, gap: 16, width: '100%', maxWidth: 480, alignSelf: 'center' },
  stage: { alignItems: 'center' },
  eyebrow: { color: colors.accentSoft, fontFamily: fonts.bold, fontSize: 12, letterSpacing: 1.7, textTransform: 'uppercase' },
  h1: { color: colors.text, fontFamily: fonts.bold, fontSize: 28, lineHeight: 34, letterSpacing: -0.84 },
  center: { textAlign: 'center' },
  muted: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22 },
  faint: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13 },
  hint: { fontSize: 14.5, maxWidth: 320 },
  recWrap: { width: 132, height: 132, marginTop: 18, marginBottom: 6, alignItems: 'center', justifyContent: 'center' },
  recHalo: { position: 'absolute', width: 132, height: 132, borderRadius: 66 },
  recBtn: {
    width: 132, height: 132, borderRadius: 66, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#0094F2', shadowOpacity: 0.45, shadowRadius: 30, shadowOffset: { width: 0, height: 18 }, elevation: 12,
  },
  recLive: { backgroundColor: LIVE_RED, shadowColor: LIVE_RED },
  recStop: { width: 34, height: 34, borderRadius: 8, backgroundColor: '#fff' },
  bars: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 40 },
  clock: { color: colors.text, fontFamily: fonts.extrabold, fontSize: 28, letterSpacing: -0.56, fontVariant: ['tabular-nums'] },
  clockTenth: { color: colors.textSecondary },
  clockCap: { color: colors.textTertiary, fontFamily: fonts.semibold, fontSize: 16, letterSpacing: 0 },
  inputChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: 'rgba(61,220,151,0.12)' },
  inputText: { color: colors.success, fontFamily: fonts.semibold, fontSize: 12 },
  player: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 8, paddingRight: 16, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.08)' },
  playerBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center', paddingLeft: 2 },
  playerTime: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13, fontVariant: ['tabular-nums'] },
  field: { gap: 8 },
  label: { color: colors.textSecondary, fontFamily: fonts.bold, fontSize: 13 },
  input: {
    minHeight: 70, borderRadius: 16, borderWidth: 1, borderColor: 'rgba(255,255,255,0.16)', backgroundColor: 'rgba(255,255,255,0.06)',
    paddingHorizontal: 16, paddingTop: 12, paddingBottom: 12, color: colors.text, fontFamily: fonts.medium, fontSize: 16, lineHeight: 22, textAlignVertical: 'top',
  },
  note: { color: colors.textTertiary, fontFamily: fonts.medium, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    height: 30, paddingHorizontal: 11, borderRadius: 999, justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  chipOn: { borderColor: 'transparent' },
  chipDashed: { backgroundColor: 'transparent', borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.22)' },
  chipText: { color: colors.textSecondary, fontFamily: fonts.semibold, fontSize: 12.5 },
  chipTextOn: { color: colors.onAccent, fontFamily: fonts.bold },
  toggleRow: { gap: 8, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder },
  toggleHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  locked: { opacity: 0.55 },
  toggleTitle: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
  toggleNote: { color: colors.textSecondary, fontFamily: fonts.medium, fontSize: 13, lineHeight: 19 },
  glassBtn: {
    height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22,
    backgroundColor: colors.glass, borderWidth: 1, borderColor: colors.glassBorder,
  },
  glassBtnText: { color: colors.text, fontFamily: fonts.bold, fontSize: 15 },
});

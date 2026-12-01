/**
 * Hands-free voice control. Push-to-talk by default (tap the mic chip, or the big button
 * in hands-free mode); "always listening" is an opt-in for glasses wearers. Everything
 * goes through the shared grammar in @poddn/core so phone, web/VR and Alexa behave alike.
 */
import {
  type VoiceCommand, type VoiceContext, confirmationFor, getTopic, parseVoiceCommand, whoIsThis,
} from '@poddn/core';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useRouter } from 'expo-router';
import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { useActions } from '@/hooks/use-actions';
import { track } from '@/lib/analytics';
import { earcon } from '@/lib/feedback';
import { say } from '@/lib/narrator';
import { PLAYBACK_RATES, usePlayer, usePlayerControls } from './player';
import { useSettings } from './settings';
import { useToast } from './toast';

/** A screen (e.g. the recorder) can claim commands before the global handler sees them. */
export type VoiceInterceptor = {
  context: () => VoiceContext;
  handle: (cmd: VoiceCommand) => boolean;
};

interface VoiceContextValue {
  available: boolean;
  listening: boolean;
  alwaysOn: boolean;
  partial: string;
  lastHeard: string;
  lastCommand: VoiceCommand | null;
  start: () => Promise<void>;
  stop: () => void;
  setAlwaysOn: (on: boolean) => void;
  /** Run a command as if it had been spoken (used by buttons in hands-free mode). */
  run: (cmd: VoiceCommand) => void;
  handleText: (text: string) => VoiceCommand | null;
  setInterceptor: (i: VoiceInterceptor | null) => void;
}

const Ctx = createContext<VoiceContextValue | null>(null);

const CONTEXTUAL = ['next', 'skip', 'back', 'pause', 'play', 'like that', 'save it', 'follow them', 'who is this', 'reply', 'record', 'post it', 'done', 'cancel', 'faster', 'slower', 'trending', 'following', 'for you'];

export function VoiceProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const toast = useToast();
  const { settings } = useSettings();
  const player = usePlayer();
  const controls = usePlayerControls();
  const actions = useActions();

  const [listening, setListening] = useState(false);
  const [alwaysOn, setAlwaysOnState] = useState(false);
  const [partial, setPartial] = useState('');
  const [lastHeard, setLastHeard] = useState('');
  const [lastCommand, setLastCommand] = useState<VoiceCommand | null>(null);
  const interceptorRef = useRef<VoiceInterceptor | null>(null);
  const resumeAfterRef = useRef(false);
  const alwaysOnRef = useRef(false);
  const stateRef = useRef({ player, controls, actions, settings });
  stateRef.current = { player, controls, actions, settings };

  const available = useMemo(() => {
    try {
      return ExpoSpeechRecognitionModule.isRecognitionAvailable();
    } catch {
      return false;
    }
  }, []);

  const speak = useCallback((text: string) => {
    const { settings: s, controls: c } = stateRef.current;
    if (!text) return;
    if (s.narrator || c.handsFree) say(text);
  }, []);

  const run = useCallback((cmd: VoiceCommand) => {
    setLastCommand(cmd);
    if (interceptorRef.current?.handle(cmd)) return;
    const { player: p, controls: c, actions: a } = stateRef.current;
    const card = p.current;
    switch (cmd.type) {
      case 'next': earcon('next'); c.next(); break;
      case 'previous': earcon('next'); c.previous(); break;
      case 'pause': c.pause(); resumeAfterRef.current = false; break;
      case 'play': c.play(); break;
      case 'replay': c.replay(); break;
      case 'like': if (card) a.like(card, true); break;
      case 'unlike': if (card) a.like(card, false); break;
      case 'save': if (card) a.save(card, true); break;
      case 'follow': if (card) a.follow(card.author.id, card.viewer.following, true, card.id); break;
      case 'unfollow': if (card) a.follow(card.author.id, card.viewer.following, false); break;
      case 'who': if (card) { c.pause(); say(whoIsThis(card)).then(() => c.play()); resumeAfterRef.current = false; } break;
      case 'read_transcript': if (card?.transcript) { c.pause(); say(card.transcript); resumeAfterRef.current = false; } break;
      case 'share': if (card) a.share(card); break;
      case 'reply':
        if (card) {
          c.pause();
          resumeAfterRef.current = false;
          router.push({ pathname: '/record', params: { replyTo: card.id, autostart: '1', handsFree: c.handsFree ? '1' : '0' } });
        }
        break;
      case 'record':
        c.pause();
        resumeAfterRef.current = false;
        router.push({ pathname: '/record', params: { autostart: '1', handsFree: c.handsFree ? '1' : '0' } });
        break;
      case 'speed': {
        const i = PLAYBACK_RATES.indexOf(p.rate);
        const nextRate = cmd.direction === 'normal' ? 1
          : cmd.direction === 'up' ? PLAYBACK_RATES[Math.min(PLAYBACK_RATES.length - 1, i + 1)]!
          : PLAYBACK_RATES[Math.max(0, i - 1)]!;
        c.setRate(nextRate);
        toast(`Speed ${nextRate}×`);
        break;
      }
      case 'feed':
        router.navigate({ pathname: '/', params: { mode: cmd.mode } });
        break;
      case 'topic':
        router.push({ pathname: '/topic/[slug]', params: { slug: cmd.topic, autoplay: '1' } });
        toast(`Playing ${getTopic(cmd.topic)?.name ?? cmd.topic}`);
        break;
      case 'stop_recording': case 'post': case 'cancel':
        // Only meaningful on the recorder, which intercepts them.
        break;
    }
    const line = confirmationFor(cmd);
    if (line && !['who', 'read_transcript', 'record', 'reply'].includes(cmd.type)) speak(line);
  }, [router, speak, toast]);

  const handleText = useCallback((text: string) => {
    setLastHeard(text);
    const ctx = interceptorRef.current?.context() ?? {};
    const cmd = parseVoiceCommand(text, ctx);
    track('voice_command', { type: cmd?.type ?? 'unrecognized' });
    if (cmd) run(cmd);
    else {
      earcon('error');
      if (!alwaysOnRef.current) toast(`Didn’t catch a command in “${text}”`);
    }
    return cmd;
  }, [run, toast]);

  useSpeechRecognitionEvent('start', () => {
    setListening(true);
    setPartial('');
  });
  useSpeechRecognitionEvent('end', () => {
    setListening(false);
    setPartial('');
    if (alwaysOnRef.current) {
      setTimeout(() => { if (alwaysOnRef.current) beginRecognition(true); }, 250);
    } else {
      earcon('listen-stop');
      if (resumeAfterRef.current) stateRef.current.controls.play();
      resumeAfterRef.current = false;
    }
  });
  useSpeechRecognitionEvent('result', (ev) => {
    const text = ev.results[0]?.transcript ?? '';
    if (!ev.isFinal) {
      setPartial(text);
      return;
    }
    if (text.trim()) handleText(text);
  });
  useSpeechRecognitionEvent('error', (ev) => {
    setListening(false);
    if (ev.error !== 'no-speech' && ev.error !== 'aborted' && !alwaysOnRef.current) toast(`Voice: ${ev.message || ev.error}`, 'error');
  });

  function beginRecognition(continuous: boolean) {
    ExpoSpeechRecognitionModule.start({
      lang: 'en-US',
      interimResults: true,
      continuous,
      contextualStrings: CONTEXTUAL,
      addsPunctuation: false,
      // Keep playback going and route through Bluetooth (glasses) mics when present.
      iosCategory: {
        category: 'playAndRecord',
        categoryOptions: ['defaultToSpeaker', 'allowBluetooth', 'allowBluetoothA2DP', 'mixWithOthers'],
        mode: 'default',
      },
    });
  }

  const start = useCallback(async () => {
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      toast('Allow microphone + speech recognition for voice commands.', 'error');
      return;
    }
    const { player: p, controls: c } = stateRef.current;
    if (!alwaysOnRef.current && p.playing) {
      resumeAfterRef.current = true;
      c.pause();
    }
    earcon('listen-start');
    beginRecognition(alwaysOnRef.current);
  }, [toast]);

  const stop = useCallback(() => {
    ExpoSpeechRecognitionModule.stop();
  }, []);

  const setAlwaysOn = useCallback((on: boolean) => {
    alwaysOnRef.current = on;
    setAlwaysOnState(on);
    if (on) start();
    else ExpoSpeechRecognitionModule.abort();
  }, [start]);

  const setInterceptor = useCallback((i: VoiceInterceptor | null) => {
    interceptorRef.current = i;
  }, []);

  const value = useMemo<VoiceContextValue>(() => ({
    available, listening, alwaysOn, partial, lastHeard, lastCommand, start, stop, setAlwaysOn, run, handleText, setInterceptor,
  }), [available, listening, alwaysOn, partial, lastHeard, lastCommand, start, stop, setAlwaysOn, run, handleText, setInterceptor]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useVoice() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useVoice outside VoiceProvider');
  return ctx;
}

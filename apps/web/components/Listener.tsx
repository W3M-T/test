'use client';

/**
 * The web + VR listener. Vertical snap feed of glass pages; designed to work hands-free:
 *  - touch / wheel / ↑ ↓ / Space / L S F (keyboard)
 *  - Gamepad API (Meta Quest controllers, Xbox pads): stick up/down, A = play/pause, trigger = like
 *  - Push-to-talk voice commands (V, or the mic button on headsets) through the shared @poddn/core grammar
 *  - Optional narrator that announces each speaker, plus earcons for actions (button on headsets, N anywhere)
 */
import { brandHue, confirmationFor, narratorIntro, parseVoiceCommand, tagLabel, TOPICS, whoIsThis, type BlurbCard, type FeedMode, type VoiceCommand, nameOf, formatDuration } from '@poddn/core';
import Link from 'next/link';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { resolveAudioUrl } from '@/lib/audio';
import { useViewerId } from '@/lib/use-viewer';
import { browserSupabase, clientIsDemo, fetchFeed, recordListen, setFollow, setLike, setSave, type WriteResult } from '@/lib/client-data';
import { useHandsFreeDevice } from '@/lib/device';
import { earcon, say, stopSpeaking } from '@/lib/sound';
import { useHoldToSpeed, type HoldControls } from '@/lib/use-hold-to-speed';
import { usePlayback } from '@/lib/use-playback';
import { forgetPosition, rememberMode, rememberPosition, worthResuming } from '@/lib/resume';
import { useSpeechCommands } from '@/lib/use-speech';
import { nearestRateIndex, PLAYBACK_RATES, updateMySettings, useMySettings } from '@/lib/settings';
import type { BlockTarget } from '@/lib/safety';
import { AppNav } from './AppNav';
import { AuthNav } from './auth/AuthNav';
import { ActionRail, GlassCard } from './BlurbCardView';
import { Logo, MicIcon, NarratorIcon, PlayIcon } from './Icons';
import { SafetyMenu } from './safety/Safety';
import { ShareSheet } from './ShareSheet';
import { DeletePodButton } from './DeletePod';
import { HoldSpeedPill } from './HoldSpeedPill';
import { ConversationPanel } from './conversation/ConversationPanel';
import type { ConversationController } from './conversation/Conversation';
import type { ConversationTab } from '@/lib/conversation';
import { onReplyLive } from '@/lib/pending-replies';
import { ampAt, Aurora, topicHue, VoiceOrb } from './Visuals';

const INTRO_KEY = 'poddn.listenIntroSeen';

type Tab = Exclude<FeedMode, 'topic'>;
const TABS: { mode: Tab; label: string }[] = [
  { mode: 'following', label: 'Following' },
  { mode: 'for_you', label: 'For You' },
  { mode: 'trending', label: 'Trending' },
];
const RATES = PLAYBACK_RATES;

interface Override { liked?: boolean; saved?: boolean; likeDelta?: number }
type Action = 'like' | 'save' | 'follow' | 'share' | 'reply' | 'comments' | 'toggle';

interface Counts { replies: number; comments: number }

type HoldPlayer = Omit<HoldControls, 'enabled' | 'playing'> & { started: boolean };

interface PageProps {
  blurb: BlurbCard;
  /** Counts the conversation panel last saw (fresher than the card). */
  counts?: Counts;
  index: number;
  active: boolean;
  timeMs: number;
  playing: boolean;
  following: boolean;
  liked: boolean;
  saved: boolean;
  likeCount: number;
  onAction: (action: Action, index: number) => void;
  onSeek: (fraction: number) => void;
  /** Player controls for hold-to-speed on the active slide. */
  hold: HoldPlayer;
  register: (index: number, el: HTMLElement | null) => void;
  onToast: (message: string) => void;
  onBlocked: (target: BlockTarget) => void;
}

const FeedPage = memo(function FeedPage(p: PageProps) {
  const b = p.blurb;
  const railBlurb = useMemo(
    () => (p.counts ? { ...b, reply_count: p.counts.replies, comment_count: p.counts.comments } : b),
    [b, p.counts],
  );
  const hue = topicHue(b.topic);
  const time = p.active ? p.timeMs : 0;
  const progress = b.duration_ms > 0 ? time / b.duration_ms : 0;
  const anonymous = b.is_anonymous && !b.viewer.is_author;
  // Hold the orb or the card (not its buttons or waveform) to hear this pod at 2× until release.
  const hold = useHoldToSpeed({ ...p.hold, enabled: p.active && p.hold.started, playing: p.playing });
  return (
    <section className="page" ref={(el) => p.register(p.index, el)} data-index={p.index} aria-roledescription="slide" aria-label={`${p.index + 1}: ${nameOf(b.author, b.is_anonymous && !b.viewer.is_author)}`}>
      <Aurora hue={hue} />
      <div className="stage hold-zone" {...hold.handlers}>
        <HoldSpeedPill holding={hold.holding} rate={p.hold.rate} />
        <div className="orb-wrap" onClick={() => p.onAction('toggle', p.index)}>
          <VoiceOrb amp={p.active ? ampAt(b.waveform, progress, p.playing) : 0} hue={hue} label={anonymous ? '' : b.author.handle} size={220} anonymous={anonymous} photo={b.author.avatar_url} />
        </div>
        <GlassCard
          blurb={b}
          timeMs={time}
          playing={p.active && p.playing}
          following={p.following}
          showPlayButton
          onToggle={() => p.onAction('toggle', p.index)}
          onSeek={p.active ? p.onSeek : undefined}
          onFollow={() => p.onAction('follow', p.index)}
        />
      </div>
      <ActionRail
        blurb={railBlurb}
        liked={p.liked}
        saved={p.saved}
        likeCount={p.likeCount}
        onLike={() => p.onAction('like', p.index)}
        onSave={() => p.onAction('save', p.index)}
        onShare={() => p.onAction('share', p.index)}
        onReply={() => p.onAction('reply', p.index)}
        onComments={() => p.onAction('comments', p.index)}
        more={
          <>
            <DeletePodButton id={b.id} isAuthor={b.viewer.is_author} variant="rail" onToast={p.onToast} onDeleted={() => p.onBlocked({ kind: 'anonymous', blurbId: b.id })} />
            <SafetyMenu blurb={b} variant="rail" onToast={p.onToast} onBlocked={p.onBlocked} />
          </>
        }
      />
    </section>
  );
});

export default function Listener({ initial, initialMode = 'for_you', initialTopic = null, initialTag = null, pinnedId = null, resumeMs = null, initialConversation = null }: {
  initial: BlurbCard[];
  initialMode?: FeedMode;
  initialTopic?: string | null;
  /** #tag filter (?tag=), combinable with a category. */
  initialTag?: string | null;
  /** A pod opened by link (?b=), kept first. */
  pinnedId?: string | null;
  /** The pinned pod is the one you were part-way through last time: it starts here (lib/resume.ts). */
  resumeMs?: number | null;
  /** ?c=voice|comments with ?b=: open that pod's conversation (where logging in brings people back). */
  initialConversation?: ConversationTab | null;
}) {
  const [mode, setMode] = useState<FeedMode>(initialMode);
  const [topic, setTopic] = useState<string | null>(initialTopic);
  const [tag, setTag] = useState<string | null>(initialTag);
  // On narrow phones the category row scrolls sideways: keep the selected one in view.
  useEffect(() => {
    document.querySelector<HTMLElement>('.topics .pill.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [topic]);
  const [items, setItems] = useState<BlurbCard[]>(initial);
  const [active, setActive] = useState(0);
  const [started, setStarted] = useState(false);
  /** The "how to browse" tip on the start overlay shows once per browser. null until storage is read,
   *  so a returning listener never sees it flash in before hydration. */
  const [introSeen, setIntroSeen] = useState<boolean | null>(null);
  useEffect(() => {
    let seen = false;
    try { seen = localStorage.getItem(INTRO_KEY) === '1'; } catch { /* storage blocked: show it */ }
    setIntroSeen(seen);
  }, []);
  useEffect(() => {
    if (!started || introSeen !== false) return;
    try { localStorage.setItem(INTRO_KEY, '1'); } catch { /* storage blocked */ }
    setIntroSeen(true);
  }, [started, introSeen]);
  /** Your saved Listening settings (the same ones as the phone app); defaults when signed out. */
  const mySettings = useMySettings();
  const saved = 'settings' in mySettings ? mySettings.settings : null;
  const [narrator, setNarrator] = useState(false);
  /** Narrator + voice buttons only on headsets/glasses (lib/device.ts). Keys N and V work everywhere. */
  const handsFree = useHandsFreeDevice();
  const [rateIdx, setRateIdx] = useState(1);
  const [exhausted, setExhausted] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Record<string, Override>>({});
  const [follows, setFollows] = useState<Record<string, boolean>>({});
  const [sharing, setSharing] = useState<BlurbCard | null>(null);
  const [convo, setConvo] = useState<{ pod: BlurbCard; tab: ConversationTab; autoRecord: 'voice' | 'key' | null } | null>(() => {
    const pod = pinnedId && initialConversation ? initial.find((b) => b.id === pinnedId) : undefined;
    return pod ? { pod, tab: initialConversation!, autoRecord: null } : null;
  });
  const convoRef = useRef(convo);
  convoRef.current = convo;
  const convoCtl = useRef<ConversationController | null>(null);
  const [counts, setCounts] = useState<Record<string, Counts>>({});
  /** Whether the pod was playing when the panel opened, to pick it up again on close. */
  const resumeAfterConvo = useRef(false);

  const feedRef = useRef<HTMLDivElement | null>(null);
  const pages = useRef<Map<number, HTMLElement>>(new Map());
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const activeRef = useRef(active);
  activeRef.current = active;
  const viewerId = useViewerId();
  const loadingMore = useRef(false);
  /** Bumped on every feed switch: a response for an older feed is dropped. */
  const feedSeq = useRef(0);
  /** The pod being heard: `ms` is time actually played (seeks and the demo's silent clock don't count). */
  const lastPlayed = useRef<{ id: string; ms: number; lastT: number; done: boolean } | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Where the pinned pod starts on first play, when you're picking up where you left off. */
  const resumeAt = useRef(resumeMs);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  const goTo = useCallback((i: number) => {
    const el = feedRef.current;
    if (!el) return;
    const max = itemsRef.current.length; // last index is the end page
    const target = Math.max(0, Math.min(i, max));
    el.scrollTo({ top: target * el.clientHeight, behavior: 'smooth' });
  }, []);

  const playback = usePlayback({
    onEnded: () => {
      const b = itemsRef.current[activeRef.current];
      const lp = lastPlayed.current;
      if (b && lp?.id === b.id && !lp.done) {
        lp.done = true;
        void recordListen(b.id, Math.min(lp.ms, b.duration_ms), true);
      }
      // With the conversation open, stay on this pod.
      if (!convoRef.current) goTo(activeRef.current + 1);
    },
    // Autoplay was refused (the browser wants a tap first): bring back the Start listening button.
    onBlocked: () => { if (autoStarted.current) { autoStarted.current = false; setStarted(false); } },
  });
  const { state: pb, load, toggle, pause, play, seek, setRate } = playback;
  const pbRef = useRef(pb);
  pbRef.current = pb;

  // ---------------------------------------------------------------- your Listening settings
  // Narrator and speed follow your saved settings, and changing them here saves them.
  useEffect(() => { if (saved) setNarrator(saved.narrator); }, [saved?.narrator]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!saved) return;
    const i = nearestRateIndex(saved.playback_rate);
    setRateIdx(i);
    setRate(RATES[i]!);
  }, [saved?.playback_rate, setRate]); // eslint-disable-line react-hooks/exhaustive-deps
  const changeNarrator = useCallback((next: boolean) => {
    setNarrator(next);
    void updateMySettings({ narrator: next });
  }, []);
  // Autoplay: start without the Start listening button when the browser allows sound already
  // (you've clicked or tapped on the site this visit). A fresh page load always needs one tap,
  // and a first-time listener sees the button once for its tip.
  const autoStarted = useRef(false);
  const autoChecked = useRef(false);
  useEffect(() => {
    if (autoChecked.current || !saved || introSeen === null || items.length === 0) return;
    autoChecked.current = true;
    const activation = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
    if (saved.autoplay && introSeen && activation?.hasBeenActive && !startedRef.current) {
      autoStarted.current = true;
      setStarted(true);
    }
  }, [saved, introSeen, items.length]);
  useEffect(() => {
    if (pb.failed) showToast('Couldn’t load this pod’s audio. Press play to try again.');
  }, [pb.failed, showToast]);
  {
    const lp = lastPlayed.current;
    if (lp && !lp.done && items[active]?.id === lp.id) {
      const d = pb.timeMs - lp.lastT;
      // Small forward steps while playing are listening; jumps are seeks.
      if (pb.playing && !pb.simulated && d > 0 && d < 2000) lp.ms += d;
      lp.lastT = pb.timeMs;
    }
  }

  // ---------------------------------------------------------------- picking up where you left off
  // Listening is what you were last doing, and the pod you're part-way through comes back first
  // next time, paused where you left it. Finished or barely started: nothing to come back to.
  useEffect(() => {
    const b = itemsRef.current[active];
    const lp = lastPlayed.current;
    if (!started || !b || lp?.id !== b.id || pb.failed) return;
    if (pb.playing) rememberMode('listen');
    if (worthResuming(pb.timeMs, b.duration_ms)) rememberPosition(b.id, pb.timeMs);
    else if (pb.playing || lp.done) forgetPosition();
  }, [started, active, pb.timeMs, pb.playing, pb.failed]);

  // ---------------------------------------------------------------- active page tracking
  const register = useCallback((index: number, el: HTMLElement | null) => {
    if (el) pages.current.set(index, el);
    else pages.current.delete(index);
  }, []);

  useEffect(() => {
    const root = feedRef.current;
    if (!root) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting && e.intersectionRatio >= 0.6) {
            const idx = Number((e.target as HTMLElement).dataset.index);
            if (Number.isFinite(idx)) setActive(idx);
          }
        }
      },
      { root, threshold: [0.6] },
    );
    pages.current.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items]);

  // ---------------------------------------------------------------- play the active blurb
  useEffect(() => {
    const prev = lastPlayed.current;
    const b = items[active];
    if (prev && prev.id !== b?.id && !prev.done) void recordListen(prev.id, prev.ms, false);
    if (!b) {
      pause();
      lastPlayed.current = null;
      return;
    }
    if (!started) return;
    // The pod you were part-way through picks up where you left it, once.
    const from = resumeAt.current && b.id === pinnedId ? resumeAt.current : 0;
    resumeAt.current = null;
    lastPlayed.current = { id: b.id, ms: 0, lastT: from, done: false };
    let cancelled = false;
    const go = () => { if (!cancelled) load(resolveAudioUrl(b.audio_url), b.duration_ms, true, from); };
    stopSpeaking();
    if (narrator) {
      load(null, b.duration_ms, false);
      void say(narratorIntro(b)).then(go);
    } else go();
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, started, items[active]?.id]);

  // ---------------------------------------------------------------- the viewer's own first page
  // The server renders the first page without the viewer's session. Once we know someone is signed
  // in, load it again as them, so their blocks, likes, saves and Following feed apply. Only before
  // they press play, so nothing changes under them.
  const startedRef = useRef(started);
  startedRef.current = started;
  useEffect(() => {
    const sb = clientIsDemo ? null : browserSupabase();
    if (!sb) return;
    let live = true;
    const seq = feedSeq.current;
    void sb.auth.getSession().then(async ({ data }) => {
      if (!live || !data.session) return;
      const fresh = await fetchFeed({ mode: initialMode, topic: initialTopic, tag: initialTag, limit: 10 }).catch(() => null);
      if (!live || !fresh || startedRef.current || seq !== feedSeq.current) return;
      setItems((cur) => {
        const pin = pinnedId ? cur.find((b) => b.id === pinnedId) : undefined;
        return pin ? [pin, ...fresh.filter((b) => b.id !== pin.id)] : fresh;
      });
      setExhausted(fresh.length === 0);
    });
    return () => { live = false; };
    // Once, on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------------------------------------------------------------- infinite feed
  useEffect(() => {
    if (exhausted || loadingMore.current || active < items.length - 3) return;
    loadingMore.current = true;
    const seq = feedSeq.current;
    fetchFeed({ mode, topic, tag, limit: 10, exclude: items.map((b) => b.id) })
      .then((more) => {
        if (seq !== feedSeq.current) return;
        if (more.length === 0) setExhausted(true);
        else setItems((cur) => [...cur, ...more.filter((m) => !cur.some((c) => c.id === m.id))]);
      })
      // A failed page isn't the end of the feed: the next scroll tries again.
      .catch(() => { if (seq === feedSeq.current) showToast('Couldn’t load more. Keep scrolling to try again.'); })
      .finally(() => { loadingMore.current = false; });
  }, [active, items, mode, topic, tag, exhausted, showToast]);

  /** Switch feeds; a tag filter stays unless `nextTag` says otherwise (null clears it). */
  const switchFeed = useCallback(async (nextMode: FeedMode, nextTopic: string | null, nextTag: string | null = null) => {
    stopSpeaking();
    pause();
    const seq = ++feedSeq.current;
    try {
      const fresh = await fetchFeed({ mode: nextMode, topic: nextTopic, tag: nextTag, limit: 10 });
      // Switched again while this was loading: the newer switch wins.
      if (seq !== feedSeq.current) return;
      // Change the feed only now, so paging never mixes the old list with the new feed.
      setMode(nextMode);
      setTopic(nextTopic);
      setTag(nextTag);
      setExhausted(false);
      setItems(fresh);
      setActive(0);
      lastPlayed.current = null;
      feedRef.current?.scrollTo({ top: 0 });
      if (fresh.length === 0) setExhausted(true);
    } catch {
      if (seq === feedSeq.current) showToast('Could not load that feed.');
    }
  }, [pause, showToast]);

  // ---------------------------------------------------------------- actions
  /** After a block, drop what the database will now hide too, so the next pod plays. */
  const removeBlocked = useCallback((t: BlockTarget) => {
    setItems((cur) => cur.filter((b) => (t.kind === 'profile' ? b.is_anonymous || b.author.id !== t.profileId : b.id !== t.blurbId)));
  }, []);

  const handleWrite = useCallback((res: WriteResult, revert: () => void) => {
    if (res === 'signin') { revert(); showToast('Sign in (top right) to like, save and follow.'); earcon('error'); }
    if (res === 'error') { revert(); showToast('That didn’t save. Try again.'); earcon('error'); }
  }, [showToast]);

  const isLiked = useCallback((b: BlurbCard) => overrides[b.id]?.liked ?? b.viewer.liked, [overrides]);
  const isSaved = useCallback((b: BlurbCard) => overrides[b.id]?.saved ?? b.viewer.saved, [overrides]);
  const isFollowing = useCallback((b: BlurbCard) => (b.author.id ? follows[b.author.id] ?? b.viewer.following : false), [follows]);

  // ---------------------------------------------------------------- conversation panel
  const openConvo = useCallback((pod: BlurbCard, tab: ConversationTab, autoRecord: 'voice' | 'key' | null) => {
    if (convoRef.current) {
      // Already open: R / "reply" records, C switches to comments.
      if (autoRecord) convoCtl.current?.voice('record');
      return;
    }
    // (After a spoken "reply" the voice handler has already set this.)
    if (autoRecord !== 'voice') resumeAfterConvo.current = pbRef.current.playing;
    setConvo({ pod, tab, autoRecord });
  }, []);
  const closeConvo = useCallback(() => {
    setConvo(null);
    convoCtl.current = null;
    if (resumeAfterConvo.current && !pbRef.current.playing) play();
    resumeAfterConvo.current = false;
  }, [play]);
  const onConvoCounts = useCallback((c: Counts) => {
    const id = convoRef.current?.pod.id;
    if (!id) return;
    setCounts((cur) => (cur[id]?.replies === c.replies && cur[id]?.comments === c.comments ? cur : { ...cur, [id]: c }));
  }, []);
  useEffect(() => onReplyLive(() => { showToast('Your reply is live.'); earcon('ok'); }), [showToast]);

  const act = useCallback((action: Action, index: number) => {
    const b = itemsRef.current[index];
    if (!b) return;
    if (action === 'reply' || action === 'comments') { openConvo(b, action === 'reply' ? 'voice' : 'comments', null); return; }
    if (!started) setStarted(true);
    switch (action) {
      case 'toggle':
        if (index !== activeRef.current) goTo(index);
        else if (!started) setStarted(true);
        else toggle();
        return;
      case 'like': {
        const next = !(overrides[b.id]?.liked ?? b.viewer.liked);
        setOverrides((o) => ({ ...o, [b.id]: { ...o[b.id], liked: next, likeDelta: (o[b.id]?.likeDelta ?? 0) + (next ? 1 : -1) } }));
        if (next) earcon('like');
        void setLike(b.id, next).then((r) => handleWrite(r, () => setOverrides((o) => ({ ...o, [b.id]: { ...o[b.id], liked: !next, likeDelta: (o[b.id]?.likeDelta ?? 0) + (next ? -1 : 1) } }))));
        return;
      }
      case 'save': {
        const next = !(overrides[b.id]?.saved ?? b.viewer.saved);
        setOverrides((o) => ({ ...o, [b.id]: { ...o[b.id], saved: next } }));
        if (next) { earcon('save'); showToast('Saved'); }
        void setSave(b.id, next).then((r) => handleWrite(r, () => setOverrides((o) => ({ ...o, [b.id]: { ...o[b.id], saved: !next } }))));
        return;
      }
      case 'follow': {
        if (!b.author.id || b.is_anonymous) { showToast("This one is anonymous, so there's no one to follow."); return; }
        const authorId = b.author.id;
        const next = !(follows[authorId] ?? b.viewer.following);
        setFollows((f) => ({ ...f, [authorId]: next }));
        if (next) { earcon('follow'); showToast(`Following ${nameOf(b.author)}`); }
        void setFollow(authorId, next, b.id).then((r) => handleWrite(r, () => setFollows((f) => ({ ...f, [authorId]: !next }))));
        return;
      }
      case 'share':
        setSharing(b);
        return;
      default:
        return;
    }
  }, [follows, goTo, handleWrite, openConvo, overrides, showToast, started, toggle]);

  const execute = useCallback((cmd: VoiceCommand) => {
    const i = activeRef.current;
    const b = itemsRef.current[i];
    const confirm = confirmationFor(cmd);
    switch (cmd.type) {
      case 'next': goTo(i + 1); break;
      case 'previous': goTo(i - 1); break;
      case 'pause': pause(); break;
      case 'play': if (!started) setStarted(true); else play(); break;
      case 'replay': seek(0); play(); break;
      case 'like': if (b && !isLiked(b)) act('like', i); break;
      case 'unlike': if (b && isLiked(b)) act('like', i); break;
      case 'save': if (b && !isSaved(b)) act('save', i); break;
      case 'follow': if (b && !isFollowing(b)) act('follow', i); break;
      case 'unfollow': if (b && isFollowing(b)) act('follow', i); break;
      case 'share': act('share', i); break;
      case 'who': if (b) { showToast(whoIsThis(b)); void say(whoIsThis(b)); } return;
      case 'read_transcript': if (b?.transcript) void say(b.transcript); return;
      case 'reply':
        if (b) {
          if (convoRef.current) convoCtl.current?.voice('record');
          else openConvo(b, 'voice', 'voice');
          showToast('Recording your reply. Pause when you’re done, or press Stop.');
        }
        return;
      case 'record': window.location.assign('/record'); return;
      case 'stop_recording': convoCtl.current?.voice('stop'); return;
      case 'post':
        if (convoCtl.current?.voice('post')) showToast('Posting your reply…');
        return;
      case 'cancel':
        if (convoCtl.current?.voice('cancel')) showToast('Discarded.');
        return;
      case 'speed': {
        const nextIdx = cmd.direction === 'normal' ? 1 : Math.max(0, Math.min(RATES.length - 1, rateIdx + (cmd.direction === 'up' ? 1 : -1)));
        setRateIdx(nextIdx);
        setRate(RATES[nextIdx]!);
        void updateMySettings({ playback_rate: RATES[nextIdx]! });
        showToast(`${RATES[nextIdx]}×`);
        return;
      }
      case 'feed': void switchFeed(cmd.mode, null); break;
      case 'topic': void switchFeed('topic', cmd.topic); break;
      default: break;
    }
    if (confirm) {
      showToast(confirm);
      if (narrator && !['next', 'previous', 'play', 'pause'].includes(cmd.type)) void say(confirm);
    }
  }, [act, goTo, isFollowing, isLiked, isSaved, narrator, openConvo, pause, play, rateIdx, seek, setRate, showToast, started, switchFeed]);

  // ---------------------------------------------------------------- voice
  const resumeAfterVoice = useRef(false);
  const speech = useSpeechCommands((alts) => {
    // While replying, "done", "send" and "yes" mean the recording, not the feed.
    const ctx = convoRef.current ? convoCtl.current?.voiceContext() ?? {} : {};
    for (const alt of alts) {
      const cmd = parseVoiceCommand(alt, ctx);
      if (cmd) {
        if (cmd.type === 'reply' && !convoRef.current) {
          // The panel takes over: the pod picks up again when it closes, not now.
          resumeAfterConvo.current = resumeAfterVoice.current;
          resumeAfterVoice.current = false;
        }
        if (['pause', 'next', 'previous', 'feed', 'topic', 'reply', 'post', 'cancel', 'stop_recording', 'record'].includes(cmd.type)) resumeAfterVoice.current = false;
        execute(cmd);
        earcon('ok');
        return;
      }
    }
    showToast(`Didn't catch “${alts[0] ?? ''}”. Try “next” or “like that”.`);
    earcon('error');
  });
  const startVoice = useCallback(() => {
    if (!speech.supported) { showToast('Voice commands need Chrome, Edge, Safari or the Quest browser.'); return; }
    resumeAfterVoice.current = pbRef.current.playing;
    pause();
    earcon('listen');
    speech.start();
  }, [pause, showToast, speech]);
  useEffect(() => {
    if (!speech.listening && resumeAfterVoice.current) {
      resumeAfterVoice.current = false;
      play();
    }
  }, [speech.listening, play]);

  // ---------------------------------------------------------------- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // In the conversation panel, V still talks (to say "send" or "cancel") and R records.
      if (t?.closest?.('.sheet-panel') && !t.closest('[role="menu"]')) {
        if ((e.key === 'v' || e.key === 'V') && !e.repeat) startVoice();
        if ((e.key === 'r' || e.key === 'R') && !e.repeat) {
          const busy = convoCtl.current?.voiceContext();
          convoCtl.current?.voice(busy?.recording ? 'stop' : 'record');
        }
        return;
      }
      if (t?.closest?.('[role="dialog"], [role="menu"]')) return;
      const i = activeRef.current;
      switch (e.key) {
        case 'ArrowDown': case 'j': e.preventDefault(); goTo(i + 1); break;
        case 'ArrowUp': case 'k': e.preventDefault(); goTo(i - 1); break;
        case ' ': e.preventDefault(); if (!started) setStarted(true); else toggle(); break;
        case 'l': case 'L': act('like', i); break;
        case 's': case 'S': act('save', i); break;
        case 'f': case 'F': act('follow', i); break;
        case 'v': case 'V': if (!e.repeat) startVoice(); break;
        case 'n': case 'N': changeNarrator(!narrator); showToast(narrator ? 'Narrator off' : 'Narrator on'); break;
        case 'r': case 'R': if (!e.repeat) { const b = itemsRef.current[i]; if (b) openConvo(b, 'voice', 'key'); } break;
        case 'c': case 'C': { const b = itemsRef.current[i]; if (b) openConvo(b, 'comments', null); break; }
        default: return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [act, changeNarrator, goTo, narrator, openConvo, showToast, startVoice, started, toggle]);

  // ---------------------------------------------------------------- gamepads (Quest controllers)
  useEffect(() => {
    let raf = 0;
    const prev = new Map<number, { buttons: boolean[]; dir: number }>();
    const loop = () => {
      const pads = navigator.getGamepads?.() ?? [];
      for (const gp of pads) {
        if (!gp) continue;
        const state = prev.get(gp.index) ?? { buttons: [], dir: 0 };
        // The conversation panel is modal: the feed underneath doesn't move.
        if (convoRef.current) { prev.set(gp.index, { buttons: gp.buttons.map((b) => b.pressed), dir: 0 }); continue; }
        const vertical = [gp.axes[1] ?? 0, gp.axes[3] ?? 0].reduce((a, v) => (Math.abs(v) > Math.abs(a) ? v : a), 0);
        const dir = vertical > 0.6 ? 1 : vertical < -0.6 ? -1 : 0;
        if (dir !== 0 && state.dir === 0) {
          if (!started) setStarted(true);
          goTo(activeRef.current + dir);
        }
        const pressed = gp.buttons.map((b) => b.pressed);
        const edge = (i: number) => pressed[i] && !state.buttons[i];
        const xr = gp.mapping === 'xr-standard';
        const aBtn = xr ? 4 : 0;
        const triggers = xr ? [0] : [6, 7];
        if (edge(aBtn)) { if (!started) setStarted(true); else toggle(); }
        if (triggers.some(edge)) act('like', activeRef.current);
        if (!xr && edge(1)) startVoice(); // B / circle: push-to-talk
        if (!xr && edge(12)) goTo(activeRef.current - 1); // d-pad
        if (!xr && edge(13)) goTo(activeRef.current + 1);
        prev.set(gp.index, { buttons: pressed, dir });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [act, goTo, startVoice, started, toggle]);

  // PWA (installable on Meta Quest / Android)
  useEffect(() => {
    if ('serviceWorker' in navigator && process.env.NODE_ENV === 'production') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }, []);

  const holdPlayer = useMemo<HoldPlayer>(
    () => ({ started, rate: RATES[rateIdx]!, setRate, play, pause }),
    [started, rateIdx, setRate, play, pause],
  );

  const seekActive = useCallback((f: number) => {
    const b = itemsRef.current[activeRef.current];
    if (b) seek(f * b.duration_ms);
  }, [seek]);

  const tabMode: Tab | null = mode === 'topic' ? null : mode;
  const emptyMessage = useMemo(() => {
    if (mode === 'following' && items.length === 0) {
      if (clientIsDemo) return 'Nobody to show yet.';
      return viewerId
        ? 'Nothing new from people you follow. Tap Follow on a pod you like to hear more from them.'
        : 'Log in and follow people to fill this feed.';
    }
    return items.length === 0 ? 'Nothing here yet.' : "You're all caught up.";
  }, [items.length, mode, viewerId]);

  /** The first pod is the one you were part-way through: the start button picks it up. */
  const resuming = resumeMs !== null && !!pinnedId && items[0]?.id === pinnedId && active === 0;
  /** Not that one: drop the pod from last time and play the feed from the top. */
  const startFresh = () => {
    resumeAt.current = null;
    forgetPosition();
    setItems((cur) => (cur[0]?.id === pinnedId ? cur.slice(1) : cur));
    setStarted(true);
  };

  return (
    <div className="listener">
      <header className="listener-top">
        <div className="listener-bar">
          <Link href="/" className="brand" aria-label="Poddn home"><Logo size={30} /><span className="brand-word">Poddn</span></Link>
          <nav className="glass tabs" aria-label="Feeds">
            {TABS.map((t) => (
              <button key={t.mode} className={tabMode === t.mode ? 'active' : ''} onClick={() => void switchFeed(t.mode, null)} aria-pressed={tabMode === t.mode}>
                {t.label}
              </button>
            ))}
          </nav>
          <div className="tools">
            {handsFree && (
              <>
                <button className={`icon-btn${narrator ? ' on' : ''}`} onClick={() => { changeNarrator(!narrator); showToast(narrator ? 'Narrator off' : 'Narrator on — each speaker is announced'); }} aria-pressed={narrator} aria-label="Narrator" title="Narrator (N)">
                  <NarratorIcon size={20} />
                </button>
                <button className={`icon-btn${speech.listening ? ' listening' : ''}`} onClick={startVoice} aria-label="Voice command" title="Voice command (V)">
                  <MicIcon size={20} />
                </button>
              </>
            )}
            <Link href="/record" className="btn btn-primary btn-sm rec-cta"><MicIcon size={18} /> Record</Link>
            <AuthNav variant="listener" />
          </div>
        </div>
        <div className="topics" role="toolbar" aria-label="Categories">
          {tag && (
            <button className="pill tag-filter" onClick={() => void switchFeed(topic ? 'topic' : 'for_you', topic, null)} aria-label={`Remove the ${tagLabel(tag)} filter`}>
              {tagLabel(tag)} <span aria-hidden>×</span>
            </button>
          )}
          {TOPICS.map((t) => (
            <button key={t.slug} className={`pill${topic === t.slug ? ' active' : ''}`} aria-pressed={topic === t.slug}
              onClick={() => void switchFeed(topic === t.slug ? 'for_you' : 'topic', topic === t.slug ? null : t.slug, tag)}>
              {t.name}
            </button>
          ))}
        </div>
      </header>

      <div className="feed" ref={feedRef}>
        {items.map((b, i) => (
          <FeedPage
            key={b.id}
            blurb={b}
            index={i}
            active={i === active}
            timeMs={i === active ? pb.timeMs : 0}
            playing={i === active && pb.playing}
            following={isFollowing(b)}
            liked={isLiked(b)}
            saved={isSaved(b)}
            likeCount={b.like_count + (overrides[b.id]?.likeDelta ?? 0)}
            counts={counts[b.id]}
            onAction={act}
            onSeek={seekActive}
            hold={holdPlayer}
            register={register}
            onToast={showToast}
            onBlocked={removeBlocked}
          />
        ))}
        <section className="page end-page" ref={(el) => register(items.length, el)} data-index={items.length}>
          <Aurora hue={brandHue} />
          <div className="glass panel">
            <Logo size={44} />
            <h2 style={{ margin: 0 }}>{emptyMessage}</h2>
            <p className="muted" style={{ margin: 0 }}>Have something to say? Record a pod right here.</p>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              <Link href="/record" className="btn btn-primary btn-sm"><MicIcon size={16} /> Record a pod</Link>
              <button className="btn btn-glass btn-sm" onClick={() => void switchFeed('for_you', null)}>Back to For You</button>
              <button className="btn btn-glass btn-sm" onClick={() => void switchFeed('trending', null)}>Trending</button>
            </div>
          </div>
        </section>
      </div>

      {!started && items.length > 0 && (
        <div className="start-overlay">
          <div className="glass panel">
            <button className="big-play" onClick={() => setStarted(true)} aria-label={resuming ? 'Keep listening' : 'Start listening'}><PlayIcon size={34} /></button>
            <h2>{resuming ? 'Pick up where you left off' : 'Start listening'}</h2>
            {resuming && resumeMs !== null && (
              <p className="resume-note">
                {nameOf(items[0]?.author, items[0]?.is_anonymous)} · {formatDuration(resumeMs)} of {formatDuration(items[0]?.duration_ms ?? 0)}
              </p>
            )}
            {resuming && (
              <button type="button" className="btn btn-glass btn-sm" onClick={startFresh}>Start fresh</button>
            )}
            {introSeen === false && (
              <p>
                {handsFree
                  ? <>Swipe or use ↑ ↓ to move between voices. Press <kbd>V</kbd> or the mic and say “next”, “like that” or “who is this”.</>
                  : <>Swipe or scroll to move between voices. Like what you hear, or tap Record to add your own.</>}
              </p>
            )}
          </div>
        </div>
      )}

      <div className="hints" aria-hidden>
        <span><kbd>↑</kbd> <kbd>↓</kbd> browse</span>
        <span><kbd>Space</kbd> play</span>
        <span><kbd>L</kbd> like</span>
        <span><kbd>S</kbd> save</span>
        <span><kbd>F</kbd> follow</span>
        <span><kbd>R</kbd> reply</span>
        <span><kbd>C</kbd> comments</span>
        {handsFree && <span><kbd>V</kbd> voice</span>}
        {handsFree && <span><kbd>N</kbd> narrator</span>}
        {pb.simulated && started && <span>· preview audio</span>}
      </div>

      {toast && <div className="glass toast" role="status">{toast}</div>}
      {sharing && <ShareSheet pod={sharing} onClose={() => setSharing(null)} />}
      {convo && (
        <ConversationPanel
          key={convo.pod.id}
          pod={convo.pod}
          tab={convo.tab}
          autoRecord={convo.autoRecord}
          onClose={closeConvo}
          onCounts={onConvoCounts}
          onToast={showToast}
          controllerRef={convoCtl}
          onTake={(handsFree) => {
            if (!handsFree) return;
            // Hands-free: ask, then listen once for "send" or "cancel".
            void (narrator ? say('Got it. Say send, or cancel.') : Promise.resolve()).then(() => startVoice());
          }}
        />
      )}
      <AppNav />
    </div>
  );
}

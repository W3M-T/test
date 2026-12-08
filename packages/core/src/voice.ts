/**
 * One voice grammar for every surface: phone hands-free mode, glasses, the web/VR
 * listener and the Alexa skill (which maps its intents onto the same commands).
 *
 * Speech recognizers return messy text ("uh, next one please"), so this parser is
 * forgiving: it strips wake words and filler, then matches ordered patterns.
 */
import { getTopic, matchTopic } from './topics';
import type { FeedMode } from './types';

export type VoiceCommand =
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'pause' }
  | { type: 'play' }
  | { type: 'replay' }
  | { type: 'like' }
  | { type: 'unlike' }
  | { type: 'save' }
  | { type: 'follow' }
  | { type: 'unfollow' }
  | { type: 'who' }
  | { type: 'share' }
  | { type: 'reply' }
  | { type: 'record' }
  | { type: 'stop_recording' }
  | { type: 'post' }
  | { type: 'cancel' }
  | { type: 'read_transcript' }
  | { type: 'speed'; direction: 'up' | 'down' | 'normal' }
  | { type: 'feed'; mode: Exclude<FeedMode, 'topic'> }
  | { type: 'topic'; topic: string };

export type VoiceCommandType = VoiceCommand['type'];

export interface VoiceContext {
  /** While recording, "done"/"stop" end the recording instead of pausing playback. */
  recording?: boolean;
  /** While reviewing a fresh recording, "yes"/"send" posts it. */
  reviewing?: boolean;
}

// Speech recognizers hear "Poddn" many ways: podden, pod in, pod and, pot in, padden…
const WAKE = /^(?:hey |ok(?:ay)? |hi )?(?:poddn|podden|poden|podin|pod (?:in|and|den|n)|pot(?:ten| in)|padd?en)\b[,\s]*/;
const FILLER = /\b(?:uh+|um+|er+|like,|please|can you|could you|would you|just|now|ok(?:ay)?|hey|go ahead and|i want to|i wanna|let'?s)\b/g;

export function normalizeUtterance(text: string): string {
  let t = text.toLowerCase().replace(/[’']/g, "'").replace(/[^a-z0-9'\s]/g, ' ').replace(/\s+/g, ' ').trim();
  t = t.replace(WAKE, '');
  t = t.replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  return t;
}

type Rule = [RegExp, (m: RegExpMatchArray, ctx: VoiceContext) => VoiceCommand | null];

const RULES: Rule[] = [
  // Recording flow comes first so "stop" means "stop recording" while recording.
  [/^(?:stop recording|done|finish(?:ed)?|that'?s it|end recording|i'?m done|stop)$/, (_m, ctx) =>
    ctx.recording ? { type: 'stop_recording' } : null],
  [/^(?:stop recording|end recording)$/, () => ({ type: 'stop_recording' })],
  [/^(?:post(?: it)?|send(?: it)?|publish(?: it)?|share it with everyone|yes post(?: it)?)$/, (_m, ctx) =>
    ctx.reviewing || ctx.recording ? { type: 'post' } : null],
  [/^(?:yes|yep|yeah|sure)$/, (_m, ctx) => (ctx.reviewing ? { type: 'post' } : null)],
  [/^(?:cancel|discard(?: it)?|never ?mind|delete (?:it|that)|scrap (?:it|that)|no)$/, () => ({ type: 'cancel' })],

  [/^(?:start recording|record(?: something| a pod| a blurb| a thought)?|new (?:pod|blurb|post|thought)|i (?:have|got) a thought|make a (?:pod|blurb)|post something)$/, () => ({ type: 'record' })],
  [/^(?:reply|respond|answer|reply to (?:this|that|them|her|him)|respond to (?:this|that|them|her|him)|talk back)$/, () => ({ type: 'reply' })],

  [/^(?:next(?: one| pod| blurb)?|skip(?: (?:this|it|that))?|swipe|nope|pass)$/, () => ({ type: 'next' })],
  [/^(?:previous(?: one)?|back|go back|last one|before that)$/, () => ({ type: 'previous' })],
  [/^(?:replay|again|play (?:that|it) again|start over|restart|from the top|say that again)$/, () => ({ type: 'replay' })],
  [/^(?:pause|stop|hold on|wait|hold up|quiet|shh+)$/, () => ({ type: 'pause' })],
  [/^(?:play|resume|continue|keep going|go|unpause)$/, () => ({ type: 'play' })],

  [/^(?:unlike(?: (?:this|that|it))?|remove (?:the )?like)$/, () => ({ type: 'unlike' })],
  [/^(?:like(?: (?:this|that|it))?|love (?:it|this|that)|heart(?: (?:it|this|that))?|i like (?:this|that|it))$/, () => ({ type: 'like' })],
  [/^(?:save(?: (?:this|that|it))?|bookmark(?: (?:this|that|it))?|save for later)$/, () => ({ type: 'save' })],
  [/^(?:unfollow(?: (?:them|her|him|this person))?)$/, () => ({ type: 'unfollow' })],
  [/^(?:follow(?: (?:them|her|him|this person|this voice))?|subscribe)$/, () => ({ type: 'follow' })],
  [/^(?:who(?: is|'?s) (?:this|that|talking|speaking)|who said (?:this|that)|who is it|whose (?:voice|blurb|pod) is this)$/, () => ({ type: 'who' })],
  [/^(?:share(?: (?:this|that|it))?|send (?:this|that) to)$/, () => ({ type: 'share' })],
  [/^(?:read (?:it|that|this)(?: to me)?|what did (?:they|she|he) say|transcript)$/, () => ({ type: 'read_transcript' })],

  [/^(?:faster|speed up|go faster)$/, () => ({ type: 'speed', direction: 'up' })],
  [/^(?:slower|slow down|go slower)$/, () => ({ type: 'speed', direction: 'down' })],
  [/^(?:normal speed|regular speed|reset speed)$/, () => ({ type: 'speed', direction: 'normal' })],

  [/^(?:(?:go to |switch to |open |play )?(?:my )?(for you|following|trending|people i follow|what'?s trending|hot)(?: feed)?)$/, (m) => {
    const word = m[1]!;
    if (word === 'for you') return { type: 'feed', mode: 'for_you' };
    if (word === 'following' || word === 'people i follow') return { type: 'feed', mode: 'following' };
    return { type: 'feed', mode: 'trending' };
  }],
  [/^(?:play|go to|switch to|open|show me|let me hear|i want|talk about|anything about|play me)(?: some| something about| pods about| blurbs about| stuff about| about)? ([a-z ]+?)(?: blurbs| stuff| talk| content| please)?$/, (m) => {
    const topic = matchTopic(m[1]!);
    return topic ? { type: 'topic', topic: topic.slug } : null;
  }],
];

export function parseVoiceCommand(text: string, ctx: VoiceContext = {}): VoiceCommand | null {
  const t = normalizeUtterance(text);
  if (!t) return null;
  for (const [re, build] of RULES) {
    const m = t.match(re);
    if (m) {
      const cmd = build(m, ctx);
      if (cmd) return cmd;
    }
  }
  // Last resort: a bare category name ("wins") switches to that category.
  const bare = matchTopic(t);
  if (bare && t.split(' ').length <= 3) return { type: 'topic', topic: bare.slug };
  return null;
}

/** Human-readable help, spoken by the narrator / Alexa and shown in the UI. */
export const VOICE_HELP: { say: string; does: string }[] = [
  { say: 'next / back', does: 'move through the feed' },
  { say: 'pause / play', does: 'control playback' },
  { say: 'like that / save it', does: 'react without looking' },
  { say: 'follow them', does: 'follow the speaker' },
  { say: 'who is this', does: 'hear who is talking' },
  { say: 'reply', does: 'record a voice reply' },
  { say: 'record', does: 'post your own pod' },
  { say: 'play wins', does: 'switch to Venting, Tips, Wins, Questions or Funny' },
];

/** Short spoken confirmations (used when earcons are off or on Alexa). */
export function confirmationFor(cmd: VoiceCommand): string {
  switch (cmd.type) {
    case 'like': return 'Liked.';
    case 'unlike': return 'Like removed.';
    case 'save': return 'Saved.';
    case 'follow': return 'Following.';
    case 'unfollow': return 'Unfollowed.';
    case 'reply': return 'Recording your reply.';
    case 'record': return 'Recording. Say done when you finish.';
    case 'stop_recording': return 'Got it. Say post to share it, or cancel.';
    case 'post': return 'Posted.';
    case 'cancel': return 'Discarded.';
    case 'speed': return cmd.direction === 'normal' ? 'Normal speed.' : cmd.direction === 'up' ? 'Faster.' : 'Slower.';
    case 'feed': return cmd.mode === 'for_you' ? 'For you.' : cmd.mode === 'following' ? 'Following.' : 'Trending.';
    case 'topic': return `Playing ${getTopic(cmd.topic)?.name ?? cmd.topic}.`;
    default: return '';
  }
}

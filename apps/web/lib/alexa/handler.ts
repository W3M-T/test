/**
 * Poddn Alexa skill: lean-back listening on smart speakers.
 * The feed streams through the AudioPlayer interface; the queue state lives in the
 * AudioPlayer token (see token.ts), so the endpoint is stateless.
 */
import { createHash, randomBytes } from 'node:crypto';
import { BRAND, TOPICS, VOICE_HELP, getTopic, matchTopic, narratorIntro, pairingCodeSSML, toGlanceCard, whoIsThis, type BlurbCard, type FeedMode, spokenName } from '@poddn/core';
import { resolveAudioUrl } from '../audio';
import type { DeviceStore, RecordPrompt } from '../store';
import { decodeToken, encodeToken, type QueueState } from './token';
import type { AlexaDirective, AlexaEnvelope, AlexaIntent, AlexaResponseBody, AudioItem } from './types';

export interface AlexaDeps {
  store: DeviceStore;
  /** Absolute https origin used for audio + art URLs. */
  siteUrl: string;
  /** Spoken name of the skill (invocation name). */
  invocationName?: string;
}

export const INVOCATION_NAME = 'podden';

// ------------------------------------------------------------------ response builders

export function escapeSsml(text: string): string {
  // Text nodes only need &, < and > escaped; quotes/apostrophes are fine and read naturally.
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const ssml = (inner: string) => ({ type: 'SSML' as const, ssml: `<speak>${inner}</speak>` });

interface SpeakOpts {
  speech?: string; // already-SSML-safe inner markup
  reprompt?: string;
  card?: { title: string; content: string };
  directives?: AlexaDirective[];
  end?: boolean;
}

function speak(o: SpeakOpts): AlexaResponseBody {
  const response: AlexaResponseBody['response'] = {};
  if (o.speech) response.outputSpeech = ssml(o.speech);
  if (o.reprompt) response.reprompt = { outputSpeech: ssml(o.reprompt) };
  if (o.card) response.card = { type: 'Simple', ...o.card };
  if (o.directives?.length) response.directives = o.directives;
  response.shouldEndSession = o.end ?? true;
  return { version: '1.0', response };
}

/** Responses to AudioPlayer / PlaybackController requests may only carry directives. */
function directivesOnly(directives: AlexaDirective[] = []): AlexaResponseBody {
  return { version: '1.0', response: directives.length ? { directives } : {} };
}

function audioItem(b: BlurbCard, token: string, siteUrl: string, offset = 0, expectedPreviousToken?: string): AudioItem | null {
  const url = resolveAudioUrl(b.audio_url, siteUrl);
  if (!url) return null;
  const glance = toGlanceCard(b);
  const art = { sources: [{ url: `${siteUrl}/icon-512.png` }] };
  return {
    stream: { url, token, offsetInMilliseconds: Math.max(0, Math.round(offset)), ...(expectedPreviousToken ? { expectedPreviousToken } : {}) },
    metadata: { title: b.title ?? glance.line2, subtitle: glance.line1, art, backgroundImage: art },
  };
}

function play(b: BlurbCard, state: QueueState, deps: AlexaDeps, behavior: 'REPLACE_ALL' | 'ENQUEUE' = 'REPLACE_ALL', offset = 0, expectedPreviousToken?: string): AlexaDirective[] {
  const item = audioItem(b, encodeToken(state), deps.siteUrl, offset, expectedPreviousToken);
  return item ? [{ type: 'AudioPlayer.Play', playBehavior: behavior, audioItem: item }] : [];
}

// ------------------------------------------------------------------ helpers

function slotValue(intent: AlexaIntent | undefined, name: string): { id: string | null; value: string | null } {
  const slot = intent?.slots?.[name];
  if (!slot) return { id: null, value: null };
  const match = slot.resolutions?.resolutionsPerAuthority?.find((a) => a.status?.code === 'ER_SUCCESS_MATCH');
  return { id: match?.values?.[0]?.value.id ?? null, value: slot.value ?? null };
}

const FEED_LABEL: Record<FeedMode, string> = {
  for_you: 'your For You feed',
  following: 'people you follow',
  trending: "what's trending",
  topic: 'that topic',
};

/** The categories PlayTopicIntent knows, as spoken: "venting, tips, wins, questions or funny". */
const TOPIC_NAMES = TOPICS.map((t) => t.name.toLowerCase());
const TOPIC_LIST = `${TOPIC_NAMES.slice(0, -1).join(', ')} or ${TOPIC_NAMES[TOPIC_NAMES.length - 1]}`;
const EXAMPLE_TOPIC = TOPIC_NAMES[0];

function listenerKey(alexaUserId: string | undefined): string | null {
  return alexaUserId ? `alexa:${createHash('sha256').update(alexaUserId).digest('hex').slice(0, 32)}` : null;
}

async function firstPlayable(deps: AlexaDeps, mode: FeedMode, topic: string | null, exclude: string[], viewer: string | null): Promise<BlurbCard | null> {
  const items = await deps.store.feed({ mode, topic, limit: 5, exclude }, viewer);
  return items.find((b) => b.audio_url) ?? null;
}

/** Next item for a queue, falling back to For You and finally starting over. */
async function nextFor(deps: AlexaDeps, state: QueueState, viewer: string | null): Promise<{ blurb: BlurbCard; state: QueueState } | null> {
  const history = [...state.recent, state.current];
  let mode = state.mode;
  let topic = state.topic;
  let b = await firstPlayable(deps, mode, topic, history, viewer);
  if (!b && mode !== 'for_you') {
    mode = 'for_you';
    topic = null;
    b = await firstPlayable(deps, mode, topic, history, viewer);
  }
  if (!b) {
    // Heard everything: loop, but never repeat the one that just played.
    b = await firstPlayable(deps, mode, topic, [state.current], viewer);
    if (b) return { blurb: b, state: { mode, topic, current: b.id, recent: [state.current] } };
    return null;
  }
  return { blurb: b, state: { mode, topic, current: b.id, recent: history } };
}

// ------------------------------------------------------------------ main entry

export async function handleAlexa(env: AlexaEnvelope, deps: AlexaDeps): Promise<AlexaResponseBody> {
  const req = env.request;
  const alexaUser = env.context?.System?.user?.userId ?? env.session?.user?.userId;
  const viewer = alexaUser && deps.store.writable ? await deps.store.resolveDeviceRef('alexa', alexaUser).catch(() => null) : null;
  const playerToken = env.context?.AudioPlayer?.token;
  const playerOffset = env.context?.AudioPlayer?.offsetInMilliseconds ?? 0;
  const invocation = deps.invocationName ?? INVOCATION_NAME;
  const linkHint = `To like, follow and record, say: Alexa, ask ${invocation} to link my account.`;

  const startFeed = async (mode: FeedMode, topic: string | null, intro: string, end = true): Promise<AlexaResponseBody> => {
    let effectiveMode = mode;
    let lead = intro;
    if (mode === 'following' && !viewer) {
      effectiveMode = 'for_you';
      lead = `Link your account to hear people you follow. For now, here's what people are saying.`;
    }
    let b = await firstPlayable(deps, effectiveMode, topic, [], viewer);
    if (!b && effectiveMode !== 'for_you') {
      // An empty category or feed never leaves the speaker silent: play For You instead.
      const empty = topic ? (getTopic(topic)?.name ?? topic) : FEED_LABEL[effectiveMode];
      b = await firstPlayable(deps, 'for_you', null, [], viewer);
      if (b) {
        effectiveMode = 'for_you';
        topic = null;
        lead = `There's nothing new in ${empty} yet, so here's what people are saying.`;
      }
    }
    if (!b) return speak({ speech: escapeSsml('Nothing to play right now. Check back soon.') });
    const state: QueueState = { mode: effectiveMode, topic, current: b.id, recent: [] };
    const glance = toGlanceCard(b);
    return speak({
      speech: `${escapeSsml(lead)} <break time="300ms"/> ${escapeSsml(narratorIntro(b))}`,
      card: { title: `${BRAND.name} · ${glance.line1}`, content: `${b.title ?? glance.line2}\n${deps.siteUrl}/b/${b.id}` },
      directives: play(b, state, deps),
      end,
    });
  };

  const currentBlurb = async (): Promise<BlurbCard | null> => {
    const s = decodeToken(playerToken);
    return s ? deps.store.blurb(s.current, viewer) : null;
  };

  const needLink = () => speak({ speech: escapeSsml(`You'll need to link your ${BRAND.name} account first. Say: Alexa, ask ${invocation} to link my account.`) });

  switch (req.type) {
    case 'LaunchRequest':
      return startFeed('for_you', null, viewer ? `Welcome back to ${BRAND.name}. Here's ${FEED_LABEL.for_you}.` : `Welcome to ${BRAND.name}. Here's what people are saying. ${linkHint}`);

    case 'IntentRequest': {
      const intent = req.intent;
      switch (intent?.name) {
        case 'PlayFeedIntent': {
          const { id, value } = slotValue(intent, 'feed');
          const raw = (id ?? value ?? '').toLowerCase().replace(/\s+/g, '_');
          const mode: FeedMode = raw.includes('follow') ? 'following' : raw.includes('trend') || raw.includes('popular') || raw.includes('hot') ? 'trending' : 'for_you';
          return startFeed(mode, null, `Here's ${FEED_LABEL[mode]}.`);
        }
        case 'PlayTopicIntent': {
          const { id, value } = slotValue(intent, 'topic');
          const topic = (id && getTopic(id)) || (value ? matchTopic(value) : undefined);
          if (!topic) {
            return speak({ speech: escapeSsml(`I don't know that topic. Try ${TOPIC_LIST}.`), reprompt: escapeSsml('Which topic?'), end: false });
          }
          return startFeed('topic', topic.slug, `Here's ${topic.name}.`);
        }
        case 'AMAZON.NextIntent':
        case 'AMAZON.PreviousIntent':
        case 'AMAZON.ResumeIntent':
        case 'AMAZON.StartOverIntent':
          return navigate(intent.name, false);
        case 'AMAZON.PauseIntent':
        case 'AMAZON.StopIntent':
        case 'AMAZON.CancelIntent':
          return { version: '1.0', response: { directives: [{ type: 'AudioPlayer.Stop' }], shouldEndSession: true } };
        case 'AMAZON.LoopOnIntent':
        case 'AMAZON.LoopOffIntent':
        case 'AMAZON.ShuffleOnIntent':
        case 'AMAZON.ShuffleOffIntent':
        case 'AMAZON.RepeatIntent':
          return speak({ speech: escapeSsml(`${BRAND.name} plays a live feed, so that isn't supported. You can say next, back, or start over.`) });
        case 'WhoIsThisIntent': {
          const b = await currentBlurb();
          if (!b) return speak({ speech: escapeSsml('Nothing is playing right now.') });
          const said = b.title ? ` They said: ${b.title}` : '';
          return speak({ speech: escapeSsml(`${whoIsThis(b)}${said}`), card: { title: toGlanceCard(b).line1, content: `${b.title ?? toGlanceCard(b).line2}\n${deps.siteUrl}/b/${b.id}` } });
        }
        case 'LikeIntent':
        case 'SaveIntent':
        case 'FollowIntent': {
          if (!viewer) return needLink();
          const b = await currentBlurb();
          if (!b) return speak({ speech: escapeSsml('Nothing is playing right now.') });
          if (intent.name === 'LikeIntent') {
            await deps.store.setLike(viewer, b.id, true);
            return speak({ speech: 'Liked.' });
          }
          if (intent.name === 'SaveIntent') {
            await deps.store.setSave(viewer, b.id, true);
            return speak({ speech: escapeSsml(`Saved. Find it later in your ${BRAND.name} app.`) });
          }
          if (b.is_anonymous || !b.author.id) return speak({ speech: escapeSsml("This one is anonymous, so there's no one to follow.") });
          if (b.author.id === viewer) return speak({ speech: escapeSsml("That's you!") });
          await deps.store.setFollow(viewer, b.author.id, true, b.id);
          return speak({ speech: escapeSsml(`You're now following ${spokenName(b.author.handle)}.`) });
        }
        case 'CommentIntent': {
          if (!viewer) return needLink();
          const b = await currentBlurb();
          if (!b) return speak({ speech: escapeSsml('Nothing is playing right now.') });
          const { value } = slotValue(intent, 'comment');
          const text = (value ?? '').trim();
          if (!text) return speak({ speech: escapeSsml('What would you like to say?'), reprompt: escapeSsml('Say your comment.'), end: false });
          await deps.store.addComment(viewer, b.id, text.slice(0, 500), 'alexa');
          return speak({ speech: `Comment posted: <break time="200ms"/> ${escapeSsml(text.slice(0, 200))}` });
        }
        case 'LinkAccountIntent': {
          if (!alexaUser) return speak({ speech: escapeSsml("I couldn't identify this device.") });
          if (!deps.store.writable) {
            return speak({ speech: escapeSsml(`This ${BRAND.name} server is running in demo mode, so accounts can't be linked yet.`) });
          }
          if (viewer) {
            const me = await deps.store.profile(viewer, viewer);
            return speak({ speech: escapeSsml(`This device is already linked${me ? ` to ${spokenName(me.handle)}` : ''}.`) });
          }
          // Alexa is recognised by its userId later, so the poll secret is never used.
          const secretHash = createHash('sha256').update(randomBytes(32)).digest('hex');
          const link = await deps.store.startLink('alexa', 'Alexa', secretHash, alexaUser);
          const host = deps.siteUrl.replace(/^https?:\/\//, '');
          return speak({
            speech: `Your ${BRAND.name} code is ${pairingCodeSSML(link.code)}. <break time="500ms"/> Again, that's ${pairingCodeSSML(link.code)}. ` +
              `Open ${BRAND.name} on your phone, go to Settings, then Devices, and enter it. You can also go to ${escapeSsml(host)} slash link.`,
            card: { title: `Link ${BRAND.name}`, content: `Your code: ${link.code.slice(0, 3)} ${link.code.slice(3)}\nEnter it in the ${BRAND.name} app (Settings → Devices) or at ${deps.siteUrl}/link\nThe code expires in 10 minutes.` },
          });
        }
        case 'RecordIntent':
        case 'ReplyIntent':
          return recordOnPhone(intent.name === 'ReplyIntent');
        case 'AMAZON.NavigateHomeIntent':
        case 'AMAZON.HelpIntent': {
          const tips = VOICE_HELP.filter((h) => !['reply', 'record'].some((x) => h.say.includes(x))).map((h) => h.say).join(', ');
          return speak({
            speech: escapeSsml(`${BRAND.name} plays short thoughts from real people. While it's playing you can say: next, back, pause, or ask ${invocation} who is this, like this, save this, or follow them. You can also say: ask ${invocation} to play ${TOPIC_LIST}. To post your own, say: tell ${invocation} I have a thought, or reply, and I'll send a record button to your phone. Try one of: ${tips}. What would you like?`),
            reprompt: escapeSsml(`Say "play for you", or a topic like "play ${EXAMPLE_TOPIC}".`),
            end: false,
          });
        }
        case 'AMAZON.FallbackIntent':
        default:
          return speak({ speech: escapeSsml(`Sorry, I didn't get that. You can say next, who is this, or play a topic like ${EXAMPLE_TOPIC}.`), reprompt: escapeSsml('What would you like?'), end: false });
      }
    }

    // ---------------------------------------------------------------- AudioPlayer events
    case 'AudioPlayer.PlaybackStarted':
      return directivesOnly();

    case 'AudioPlayer.PlaybackNearlyFinished': {
      const state = decodeToken(req.token);
      if (!state) return directivesOnly();
      const next = await nextFor(deps, state, viewer);
      if (!next) return directivesOnly();
      return directivesOnly(play(next.blurb, next.state, deps, 'ENQUEUE', 0, req.token));
    }

    case 'AudioPlayer.PlaybackFinished':
    case 'AudioPlayer.PlaybackStopped': {
      const state = decodeToken(req.token);
      if (state) {
        const finished = req.type === 'AudioPlayer.PlaybackFinished';
        const b = finished ? await deps.store.blurb(state.current, viewer) : null;
        await deps.store.recordListen(viewer, state.current, {
          listened_ms: finished ? (b?.duration_ms ?? req.offsetInMilliseconds ?? 0) : (req.offsetInMilliseconds ?? 0),
          completed: finished,
          source: 'alexa',
        }, viewer ? null : listenerKey(alexaUser)).catch((e) => console.error('[alexa] record_listen', e));
      }
      return directivesOnly();
    }

    case 'AudioPlayer.PlaybackFailed': {
      console.error('[alexa] playback failed', req.error);
      const state = decodeToken(req.token);
      if (!state) return directivesOnly();
      const next = await nextFor(deps, state, viewer);
      return directivesOnly(next ? play(next.blurb, next.state, deps) : []);
    }

    // ---------------------------------------------------------------- hardware / screen buttons
    case 'PlaybackController.NextCommandIssued':
      return navigate('AMAZON.NextIntent', true);
    case 'PlaybackController.PreviousCommandIssued':
      return navigate('AMAZON.PreviousIntent', true);
    case 'PlaybackController.PlayCommandIssued':
      return navigate('AMAZON.ResumeIntent', true);
    case 'PlaybackController.PauseCommandIssued':
      return directivesOnly([{ type: 'AudioPlayer.Stop' }]);

    case 'SessionEndedRequest':
      return { version: '1.0', response: {} };
    case 'System.ExceptionEncountered':
      console.error('[alexa] exception', req.error);
      return { version: '1.0', response: {} };
    default:
      return { version: '1.0', response: {} };
  }

  /**
   * Speakers can't record (skills never get the user's audio), so recording hands off to the
   * phone: a push that opens the recorder, or the reply recorder for the pod that was playing.
   * Playback stops so the speaker doesn't end up in the recording.
   */
  async function recordOnPhone(reply: boolean): Promise<AlexaResponseBody> {
    if (!viewer) {
      return speak({ speech: escapeSsml(`Speakers can't record, so ${BRAND.name} sends a record button to your phone. Link your account first. Say: Alexa, ask ${invocation} to link my account.`) });
    }
    // Alexa keeps the last stream's token after the feed has ended; only a pod that's still in
    // the player (playing, paused or stopped by this very request) is something to reply to.
    const activity = env.context?.AudioPlayer?.playerActivity;
    const inPlayer = !!playerToken && activity !== 'IDLE' && activity !== 'FINISHED';
    const playing = reply && inPlayer ? await currentBlurb() : null;
    let prompt: RecordPrompt;
    try {
      prompt = await deps.store.promptRecord(viewer, playing?.id ?? null, 'alexa');
    } catch (e) {
      console.error('[alexa] record prompt', e);
      return speak({ speech: escapeSsml(`Sorry, I couldn't reach your phone just now. Open ${BRAND.name} and tap record.`) });
    }
    const stop: AlexaDirective[] = inPlayer ? [{ type: 'AudioPlayer.Stop' }] : [];
    if (prompt.app_devices + prompt.browsers === 0) {
      return speak({
        speech: escapeSsml(`I couldn't find a phone to send it to. Open the ${BRAND.name} app, turn on notifications in Settings, then ask me again. Or just tap record in the app.`),
        card: { title: `Record on ${BRAND.name}`, content: `Turn on notifications in the ${BRAND.name} app (Settings → Notifications), then say "Alexa, tell ${invocation} I have a thought".\nOr record now: ${deps.siteUrl}/record` },
      });
    }
    if (!prompt.queued) {
      return speak({ speech: escapeSsml(`I've just sent you a few. Check your phone, or open ${BRAND.name} and tap record.`), directives: stop });
    }
    const replyingTo = prompt.reply_to && playing?.id === prompt.reply_to ? playing : null;
    const who = replyingTo ? (replyingTo.is_anonymous ? 'this pod' : spokenName(replyingTo.author.handle)) : null;
    const lead = reply && !replyingTo ? "There's nothing to reply to right now, so I sent you a button to record a new pod." : `Check your phone. I sent you a button to ${who ? `reply to ${who}` : 'record a pod'}.`;
    return speak({
      speech: `${escapeSsml(lead)} <break time="200ms"/> ${escapeSsml('Tap it and start talking.')}`,
      card: {
        title: who ? `Reply to ${who}` : 'Record your pod',
        content: `Tap the ${BRAND.name} notification on your phone to open the recorder.\n${replyingTo ? `${deps.siteUrl}/b/${replyingTo.id}` : `${deps.siteUrl}/record`}`,
      },
      directives: stop,
    });
  }

  async function navigate(kind: string, controller: boolean): Promise<AlexaResponseBody> {
    const state = decodeToken(playerToken);
    const out = (o: SpeakOpts) => (controller ? directivesOnly(o.directives ?? []) : speak(o));
    if (!state) {
      if (controller) {
        const b = await firstPlayable(deps, 'for_you', null, [], viewer);
        return directivesOnly(b ? play(b, { mode: 'for_you', topic: null, current: b.id, recent: [] }, deps) : []);
      }
      return startFeed('for_you', null, `Here's ${FEED_LABEL.for_you}.`);
    }
    if (kind === 'AMAZON.NextIntent') {
      const next = await nextFor(deps, state, viewer);
      if (!next) return out({ speech: escapeSsml("That's everything for now.") });
      return out({ speech: escapeSsml(narratorIntro(next.blurb)), directives: play(next.blurb, next.state, deps) });
    }
    if (kind === 'AMAZON.PreviousIntent') {
      const prevId = state.recent[state.recent.length - 1];
      const prev = prevId ? await deps.store.blurb(prevId, viewer) : null;
      if (!prev) {
        const cur = await deps.store.blurb(state.current, viewer);
        return out({ speech: escapeSsml("That's the first one."), directives: cur ? play(cur, state, deps, 'REPLACE_ALL', playerOffset) : [] });
      }
      const prevState: QueueState = { ...state, current: prev.id, recent: state.recent.slice(0, -1) };
      return out({ speech: escapeSsml(narratorIntro(prev)), directives: play(prev, prevState, deps) });
    }
    // Resume / StartOver
    const cur = await deps.store.blurb(state.current, viewer);
    if (!cur) {
      // The pod is gone (deleted / hidden). PlaybackController requests may only carry directives.
      if (!controller) return startFeed(state.mode, state.topic, `Here's ${FEED_LABEL[state.mode]}.`);
      const next = await nextFor(deps, state, viewer);
      return directivesOnly(next ? play(next.blurb, next.state, deps) : []);
    }
    const offset = kind === 'AMAZON.StartOverIntent' ? 0 : playerOffset;
    return out({ directives: play(cur, state, deps, 'REPLACE_ALL', offset) });
  }
}

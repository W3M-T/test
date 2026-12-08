import { TOPICS } from '@poddn/core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as alexaPost } from '@/app/api/alexa/route';
import { handleAlexa } from '@/lib/alexa/handler';
import { decodeToken, encodeToken, TOKEN_MAX } from '@/lib/alexa/token';
import { envelope, fakeStore, intent, LINKED_ALEXA_USER, SITE, USER_ID } from './helpers';

const MAYA = '00000000-0000-4000-9000-000000000002';

function playDirective(res: Awaited<ReturnType<typeof handleAlexa>>) {
  const d = res.response.directives?.find((x) => x.type === 'AudioPlayer.Play');
  if (!d || d.type !== 'AudioPlayer.Play') throw new Error('no play directive');
  return d;
}

describe('Alexa skill', () => {
  it('launches into For You with an absolute https stream and a link hint for unlinked users', async () => {
    const res = await handleAlexa(envelope({ type: 'LaunchRequest' }), { store: fakeStore(), siteUrl: SITE });
    const play = playDirective(res);
    expect(play.playBehavior).toBe('REPLACE_ALL');
    expect(play.audioItem.stream.url).toMatch(/^https:\/\/poddn\.test\/demo\/\d\d\.m4a$/);
    expect(play.audioItem.stream.offsetInMilliseconds).toBe(0);
    expect(play.audioItem.metadata?.art?.sources[0]?.url).toBe(`${SITE}/icon-512.png`);
    const state = decodeToken(play.audioItem.stream.token)!;
    expect(state.mode).toBe('for_you');
    expect(res.response.outputSpeech?.ssml).toContain('link my account');
    expect(res.response.shouldEndSession).toBe(true);
    expect(res.response.card?.title).toContain('Poddn');
  });

  it('greets linked users without the link hint', async () => {
    const res = await handleAlexa(envelope({ type: 'LaunchRequest' }, { user: LINKED_ALEXA_USER }), { store: fakeStore(), siteUrl: SITE });
    expect(res.response.outputSpeech?.ssml).toContain('Welcome back');
    expect(res.response.outputSpeech?.ssml).not.toContain('link my account');
  });

  it('Next skips to a blurb not heard yet and keeps history in the token', async () => {
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    const res = await handleAlexa(envelope(intent('AMAZON.NextIntent'), { token }), { store: fakeStore(), siteUrl: SITE });
    const play = playDirective(res);
    const state = decodeToken(play.audioItem.stream.token)!;
    expect(state.current).not.toBe(MAYA);
    expect(state.recent).toEqual([MAYA]);
    expect(res.response.outputSpeech?.ssml).toMatch(/seconds?\./);
  });

  it('PlaybackController.Next answers with directives only', async () => {
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    const res = await handleAlexa(envelope({ type: 'PlaybackController.NextCommandIssued' }, { token }), { store: fakeStore(), siteUrl: SITE });
    expect(res.response.outputSpeech).toBeUndefined();
    expect(res.response.shouldEndSession).toBeUndefined();
    expect(playDirective(res).playBehavior).toBe('REPLACE_ALL');
  });

  it('PlaybackController.Play for a pod that is gone still answers with directives only', async () => {
    const gone = '00000000-0000-4000-9000-000000000999';
    const token = encodeToken({ mode: 'for_you', topic: null, current: gone, recent: [] });
    const res = await handleAlexa(envelope({ type: 'PlaybackController.PlayCommandIssued' }, { token }), { store: fakeStore(), siteUrl: SITE });
    expect(res.response.outputSpeech).toBeUndefined();
    expect(res.response.card).toBeUndefined();
    expect(res.response.reprompt).toBeUndefined();
    expect(res.response.shouldEndSession).toBeUndefined();
    expect(decodeToken(playDirective(res).audioItem.stream.token)!.current).not.toBe(gone);
  });

  it('PlaybackController.Play with nothing left to play returns an empty directives-only response', async () => {
    const gone = '00000000-0000-4000-9000-000000000999';
    const token = encodeToken({ mode: 'for_you', topic: null, current: gone, recent: [] });
    const res = await handleAlexa(envelope({ type: 'PlaybackController.PlayCommandIssued' }, { token }), { store: fakeStore({ feed: async () => [] }), siteUrl: SITE });
    expect(res).toEqual({ version: '1.0', response: {} });
  });

  it('suggests only topics that exist', async () => {
    const names = TOPICS.map((t) => t.name.toLowerCase());
    const unknown = await handleAlexa(envelope(intent('PlayTopicIntent', { topic: { value: 'astrophysics' } })), { store: fakeStore(), siteUrl: SITE });
    for (const n of names) expect(unknown.response.outputSpeech?.ssml).toContain(n);
    const help = await handleAlexa(envelope(intent('AMAZON.HelpIntent')), { store: fakeStore(), siteUrl: SITE });
    const fallback = await handleAlexa(envelope(intent('AMAZON.FallbackIntent')), { store: fakeStore(), siteUrl: SITE });
    for (const res of [unknown, help, fallback]) {
      const spoken = `${res.response.outputSpeech?.ssml} ${res.response.reprompt?.outputSpeech.ssml ?? ''}`;
      expect(spoken).not.toMatch(/\b(tech|technology|sports|storytime|relationships)\b/);
    }
    expect(help.response.outputSpeech?.ssml).toContain(names.at(-1)!);
  });

  it('Previous goes back through history', async () => {
    const first = '00000000-0000-4000-9000-000000000006';
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [first] });
    const res = await handleAlexa(envelope(intent('AMAZON.PreviousIntent'), { token }), { store: fakeStore(), siteUrl: SITE });
    expect(decodeToken(playDirective(res).audioItem.stream.token)!.current).toBe(first);
  });

  it('enqueues the next blurb when playback is nearly finished', async () => {
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    const res = await handleAlexa(envelope({ type: 'AudioPlayer.PlaybackNearlyFinished', token }), { store: fakeStore(), siteUrl: SITE });
    const play = playDirective(res);
    expect(play.playBehavior).toBe('ENQUEUE');
    expect(play.audioItem.stream.expectedPreviousToken).toBe(token);
    expect(res.response.outputSpeech).toBeUndefined();
    expect(decodeToken(play.audioItem.stream.token)!.current).not.toBe(MAYA);
  });

  it('records completed and partial listens from playback events', async () => {
    const store = fakeStore();
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    await handleAlexa(envelope({ type: 'AudioPlayer.PlaybackFinished', token }, { user: LINKED_ALEXA_USER }), { store, siteUrl: SITE });
    expect(store.recordListen).toHaveBeenLastCalledWith(USER_ID, MAYA, expect.objectContaining({ completed: true, source: 'alexa' }), null);
    await handleAlexa(envelope({ type: 'AudioPlayer.PlaybackStopped', token, offsetInMilliseconds: 12_000 }), { store, siteUrl: SITE });
    expect(store.recordListen).toHaveBeenLastCalledWith(null, MAYA, expect.objectContaining({ completed: false, listened_ms: 12_000 }), expect.stringMatching(/^alexa:/));
  });

  it('answers "who is this" from the current token', async () => {
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    const res = await handleAlexa(envelope(intent('WhoIsThisIntent'), { token }), { store: fakeStore(), siteUrl: SITE });
    expect(res.response.outputSpeech?.ssml).toContain('This is maya talks, with a tip.');
    expect(res.response.card?.content).toContain(`${SITE}/b/${MAYA}`);
  });

  it('never reveals anonymous speakers', async () => {
    const anon = '00000000-0000-4000-9000-000000000008';
    const token = encodeToken({ mode: 'for_you', topic: null, current: anon, recent: [] });
    const res = await handleAlexa(envelope(intent('WhoIsThisIntent'), { token }), { store: fakeStore(), siteUrl: SITE });
    expect(res.response.outputSpeech?.ssml).toContain('anonymously');
    expect(res.response.outputSpeech?.ssml).not.toContain('Priya');
  });

  it('likes for linked users and asks unlinked users to link', async () => {
    const store = fakeStore();
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    const unlinked = await handleAlexa(envelope(intent('LikeIntent'), { token }), { store, siteUrl: SITE });
    expect(unlinked.response.outputSpeech?.ssml).toContain('link your Poddn account');
    expect(store.setLike).not.toHaveBeenCalled();
    const linked = await handleAlexa(envelope(intent('LikeIntent'), { token, user: LINKED_ALEXA_USER }), { store, siteUrl: SITE });
    expect(linked.response.outputSpeech?.ssml).toContain('Liked');
    expect(store.setLike).toHaveBeenCalledWith(USER_ID, MAYA, true);
  });

  it('speaks a 6-digit pairing code bound to the Alexa user id', async () => {
    const store = fakeStore();
    const res = await handleAlexa(envelope(intent('LinkAccountIntent'), { user: 'amzn1.ask.account.NEW' }), { store, siteUrl: SITE });
    expect(store.startLink).toHaveBeenCalledWith('alexa', 'Alexa', expect.stringMatching(/^[0-9a-f]{64}$/), 'amzn1.ask.account.NEW');
    expect(res.response.outputSpeech?.ssml).toContain('<say-as interpret-as="digits">482</say-as>');
    expect(res.response.card?.content).toContain('482 915');
  });

  it('"I have a thought" sends a record button to the linked phone (speakers cannot record)', async () => {
    const store = fakeStore();
    const unlinked = await handleAlexa(envelope(intent('RecordIntent')), { store, siteUrl: SITE });
    expect(unlinked.response.outputSpeech?.ssml).toContain('link my account');
    expect(store.promptRecord).not.toHaveBeenCalled();

    const res = await handleAlexa(envelope(intent('RecordIntent'), { user: LINKED_ALEXA_USER }), { store, siteUrl: SITE });
    expect(store.promptRecord).toHaveBeenCalledWith(USER_ID, null, 'alexa');
    expect(res.response.outputSpeech?.ssml).toContain('Check your phone');
    expect(res.response.outputSpeech?.ssml).toContain('record a pod');
    expect(res.response.card?.content).toContain(`${SITE}/record`);
    expect(res.response.directives ?? []).toEqual([]); // nothing was playing
    expect(res.response.shouldEndSession).toBe(true);
  });

  it('"reply" while a pod plays stops playback and prompts a reply to that pod', async () => {
    const store = fakeStore();
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    const res = await handleAlexa(envelope(intent('ReplyIntent'), { token, user: LINKED_ALEXA_USER }), { store, siteUrl: SITE });
    expect(store.promptRecord).toHaveBeenCalledWith(USER_ID, MAYA, 'alexa');
    expect(res.response.outputSpeech?.ssml).toContain('reply to maya talks');
    expect(res.response.directives).toEqual([{ type: 'AudioPlayer.Stop' }]);
    expect(res.response.card?.content).toContain(`${SITE}/b/${MAYA}`);
  });

  it('replying to an anonymous pod never names the speaker', async () => {
    const anon = '00000000-0000-4000-9000-000000000008';
    const token = encodeToken({ mode: 'for_you', topic: null, current: anon, recent: [] });
    const res = await handleAlexa(envelope(intent('ReplyIntent'), { token, user: LINKED_ALEXA_USER }), { store: fakeStore(), siteUrl: SITE });
    expect(res.response.outputSpeech?.ssml).toContain('reply to this pod');
    expect(JSON.stringify(res.response)).not.toMatch(/priya/i);
  });

  it('"reply" with nothing playing records a new pod instead', async () => {
    const store = fakeStore();
    const res = await handleAlexa(envelope(intent('ReplyIntent'), { user: LINKED_ALEXA_USER }), { store, siteUrl: SITE });
    expect(store.promptRecord).toHaveBeenCalledWith(USER_ID, null, 'alexa');
    expect(res.response.outputSpeech?.ssml).toContain("nothing to reply to");
  });

  it('says how to turn on notifications when there is no phone or browser to reach', async () => {
    const store = fakeStore({ promptRecord: vi.fn(async () => ({ app_devices: 0, browsers: 0, reply_to: null, queued: false })) });
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    const res = await handleAlexa(envelope(intent('RecordIntent'), { token, user: LINKED_ALEXA_USER }), { store, siteUrl: SITE });
    expect(res.response.outputSpeech?.ssml).toContain("couldn't find a phone");
    expect(res.response.directives).toBeUndefined(); // keeps playing: nothing to record on
  });

  it('says so when it has just sent several (rate limited)', async () => {
    const store = fakeStore({ promptRecord: vi.fn(async () => ({ app_devices: 1, browsers: 1, reply_to: null, queued: false })) });
    const res = await handleAlexa(envelope(intent('RecordIntent'), { user: LINKED_ALEXA_USER }), { store, siteUrl: SITE });
    expect(res.response.outputSpeech?.ssml).toContain('just sent you a few');
    expect(res.response.outputSpeech?.ssml).not.toContain('I sent you a button');
  });

  it('"reply" after the feed has finished does not reply to the last pod heard', async () => {
    const store = fakeStore();
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    const env = envelope(intent('ReplyIntent'), { token, user: LINKED_ALEXA_USER });
    env.context!.AudioPlayer!.playerActivity = 'FINISHED';
    const res = await handleAlexa(env, { store, siteUrl: SITE });
    expect(store.promptRecord).toHaveBeenCalledWith(USER_ID, null, 'alexa');
    expect(res.response.outputSpeech?.ssml).toContain('nothing to reply to');
    expect(res.response.directives ?? []).toEqual([]);
  });

  it('"reply" right after pausing still replies to that pod', async () => {
    const store = fakeStore();
    const token = encodeToken({ mode: 'for_you', topic: null, current: MAYA, recent: [] });
    const env = envelope(intent('ReplyIntent'), { token, user: LINKED_ALEXA_USER });
    env.context!.AudioPlayer!.playerActivity = 'STOPPED';
    await handleAlexa(env, { store, siteUrl: SITE });
    expect(store.promptRecord).toHaveBeenCalledWith(USER_ID, MAYA, 'alexa');
  });

  it('a failed record prompt is spoken, not thrown', async () => {
    const store = fakeStore({ promptRecord: vi.fn(async () => { throw new Error('db down'); }) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await handleAlexa(envelope(intent('RecordIntent'), { user: LINKED_ALEXA_USER }), { store, siteUrl: SITE });
    expect(res.response.outputSpeech?.ssml).toContain("couldn't reach your phone");
  });

  it('an empty category plays For You instead of leaving the speaker silent', async () => {
    const base = fakeStore();
    const store = fakeStore({ feed: vi.fn(async (req, viewer) => (req.mode === 'topic' ? [] : base.feed(req, viewer))) });
    const res = await handleAlexa(envelope(intent('PlayTopicIntent', { topic: { value: 'wins', id: 'wins' } })), { store, siteUrl: SITE });
    expect(res.response.outputSpeech?.ssml).toContain("There's nothing new in Wins yet");
    expect(decodeToken(playDirective(res).audioItem.stream.token)).toMatchObject({ mode: 'for_you', topic: null });
  });

  it('plays a topic from a resolved slot', async () => {
    const res = await handleAlexa(envelope(intent('PlayTopicIntent', { topic: { value: 'rants', id: 'venting' } })), { store: fakeStore(), siteUrl: SITE });
    const state = decodeToken(playDirective(res).audioItem.stream.token)!;
    expect(state).toMatchObject({ mode: 'topic', topic: 'venting' });
  });

  it('pauses with AudioPlayer.Stop and handles unsupported built-ins', async () => {
    const pause = await handleAlexa(envelope(intent('AMAZON.PauseIntent')), { store: fakeStore(), siteUrl: SITE });
    expect(pause.response.directives).toEqual([{ type: 'AudioPlayer.Stop' }]);
    const shuffle = await handleAlexa(envelope(intent('AMAZON.ShuffleOnIntent')), { store: fakeStore(), siteUrl: SITE });
    expect(shuffle.response.outputSpeech?.ssml).toContain("isn't supported");
    const help = await handleAlexa(envelope(intent('AMAZON.HelpIntent')), { store: fakeStore(), siteUrl: SITE });
    expect(help.response.shouldEndSession).toBe(false);
  });

  it('keeps tokens under the 1024 character cap', () => {
    const ids = Array.from({ length: 60 }, (_, i) => `00000000-0000-4000-9000-${String(i).padStart(12, '0')}`);
    const t = encodeToken({ mode: 'topic', topic: 'venting', current: ids[0]!, recent: ids.slice(1) });
    expect(t.length).toBeLessThanOrEqual(TOKEN_MAX);
    expect(decodeToken(t)!.recent.length).toBeGreaterThan(5);
    expect(decodeToken('garbage')).toBeNull();
  });
});

describe('Alexa endpoint: skill id check', () => {
  afterEach(() => vi.unstubAllEnvs());
  const call = () => alexaPost(new Request(`${SITE}/api/alexa`, { method: 'POST', body: JSON.stringify(envelope({ type: 'SessionEndedRequest' })) }));
  const setup = (env: Record<string, string>) => {
    vi.stubEnv('ALEXA_VERIFY_SIGNATURE', 'false');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('ALEXA_SKILL_ID', '');
    vi.stubEnv('VERCEL_ENV', '');
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  };

  it('fails closed in production when ALEXA_SKILL_ID is unset', async () => {
    const silent = vi.spyOn(console, 'error').mockImplementation(() => {});
    setup({ NODE_ENV: 'production' });
    expect((await call()).status).toBe(503);
    setup({ NODE_ENV: 'development', VERCEL_ENV: 'production' });
    expect((await call()).status).toBe(503);
    silent.mockRestore();
  });

  it('stays permissive in development, and checks the id when it is set', async () => {
    setup({ NODE_ENV: 'development' });
    expect((await call()).status).toBe(200);
    setup({ NODE_ENV: 'production', ALEXA_SKILL_ID: 'amzn1.ask.skill.test' });
    expect((await call()).status).toBe(200);
    setup({ NODE_ENV: 'production', ALEXA_SKILL_ID: 'amzn1.ask.skill.other' });
    expect((await call()).status).toBe(400);
  });
});

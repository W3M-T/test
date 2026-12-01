import { describe, expect, it } from 'vitest';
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
    expect(res.response.outputSpeech?.ssml).toContain('This is Maya Okafor, talking about technology.');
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

  it('plays a topic from a resolved slot', async () => {
    const res = await handleAlexa(envelope(intent('PlayTopicIntent', { topic: { value: 'tech', id: 'technology' } })), { store: fakeStore(), siteUrl: SITE });
    const state = decodeToken(playDirective(res).audioItem.stream.token)!;
    expect(state).toMatchObject({ mode: 'topic', topic: 'technology' });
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
    const t = encodeToken({ mode: 'topic', topic: 'relationships', current: ids[0]!, recent: ids.slice(1) });
    expect(t.length).toBeLessThanOrEqual(TOKEN_MAX);
    expect(decodeToken(t)!.recent.length).toBeGreaterThan(5);
    expect(decodeToken('garbage')).toBeNull();
  });
});

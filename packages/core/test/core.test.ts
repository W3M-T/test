import { describe, expect, it } from 'vitest';
import {
  activeSegmentIndex, clip, completionRate, displayPairingCode, formatCount, formatDuration, formatRecordClock,
  freshness, isCompletedListen, kindForDuration, matchTopic, matchTag, cleanTags, tagLabel, getTag, getTopic, TAGS, TOPICS, MAX_TAGS, whoIsThis, confirmationFor, mixFeed, narratorIntro, normalizePeaks,
  parseVoiceCommand, qualityScore, resamplePeaks, slotFor, synthesizeSegments, tierFor, timeAgo, toGlanceCard,
  topicAffinity, pairingCodeSSML, spokenPairingCode, meteringToLevel, GLANCE_LINE_MAX,
  MAX_BLURB_MINUTES, MAX_BLURB_MS, RECORDABLE_KINDS, recordCapFor, nameOf, spokenName, MIN_AGE,
} from '../src';
import { buildDemoBlurbs, DEMO_BLURB_SEEDS, DEMO_PROFILES } from '../src/demo';

describe('formats', () => {
  it('classifies kinds by duration', () => {
    expect(kindForDuration(12_000)).toBe('thought');
    expect(kindForDuration(30_000)).toBe('thought');
    expect(kindForDuration(48_000)).toBe('blurb');
    expect(kindForDuration(4 * 60_000)).toBe('extended');
    expect(kindForDuration(12 * 60_000)).toBe('deep_dive');
  });
  it('caps pods at 3 minutes; Deep dive waits for memberships', () => {
    expect(MAX_BLURB_MS).toBe(180_000);
    expect(MAX_BLURB_MINUTES).toBe(3);
    expect(RECORDABLE_KINDS).toEqual(['thought', 'blurb', 'extended']);
    expect(recordCapFor('blurb')).toBe(90_000);
    expect(recordCapFor('extended')).toBe(180_000);
  });
  it('formats durations and counts', () => {
    expect(formatDuration(48_200)).toBe('0:48');
    expect(formatDuration(754_000)).toBe('12:34');
    expect(formatDuration(3_725_000)).toBe('1:02:05');
    expect(formatRecordClock(16_234)).toBe('00:16,23');
    expect(formatCount(318)).toBe('318');
    expect(formatCount(2400)).toBe('2.4K');
    expect(formatCount(48_200)).toBe('48K');
    expect(formatCount(1_250_000)).toBe('1.3M');
  });
});

describe('ranking', () => {
  const zero = { listens: 0, completions: 0, replays: 0, likes: 0, saves: 0, shares: 0, voiceReplies: 0, followsFrom: 0 };
  it('starts new blurbs at a neutral prior', () => {
    expect(completionRate(zero)).toBe(0.5);
    expect(qualityScore(zero)).toBeCloseTo(0.325, 5);
  });
  it('rewards completion and voice replies over raw listens', () => {
    const skimmed = { ...zero, listens: 1000, completions: 100 };
    const loved = { ...zero, listens: 100, completions: 85, voiceReplies: 10, likes: 20 };
    expect(qualityScore(loved)).toBeGreaterThan(qualityScore(skimmed));
  });
  it('decays by half-life per kind', () => {
    expect(freshness(18, 'blurb')).toBeCloseTo(0.5);
    expect(freshness(96, 'deep_dive')).toBeCloseTo(0.5);
    expect(freshness(0, 'thought')).toBe(1);
  });
  it('promotes through tiers only after each test batch clears the bar', () => {
    expect(tierFor(10, 0.9)).toBe(0);
    expect(tierFor(60, 0.5)).toBe(1);
    expect(tierFor(60, 0.4)).toBe(0);
    expect(tierFor(600, 0.6)).toBe(2);
    expect(tierFor(600, 0.5)).toBe(1);
    expect(tierFor(10_000, 0.7)).toBe(3);
  });
  it('mixes 70/20/10 and never repeats', () => {
    const mk = (p: string, n: number) => Array.from({ length: n }, (_, i) => ({ id: `${p}${i}` }));
    const out = mixFeed({ ranked: mk('r', 20), emerging: mk('e', 20), explore: mk('x', 20) }, 10);
    expect(out.map((o) => o.id[0]).join('')).toBe('rrrerrrerx');
    expect(slotFor(13)).toBe('emerging');
    const fallback = mixFeed({ ranked: mk('r', 3), emerging: [], explore: [{ id: 'r0' }] }, 10);
    expect(fallback.map((o) => o.id)).toEqual(['r0', 'r1', 'r2']);
  });
  it('computes topic affinity as capped share', () => {
    const a = topicAffinity({ technology: 6, sports: 2 });
    expect(a.technology).toBeCloseTo(1.125);
    expect(a.sports).toBeCloseTo(0.375);
    expect(topicAffinity({})).toEqual({});
  });
  it('treats long-form hook as completion', () => {
    expect(isCompletedListen(44_000, 48_000)).toBe(true);
    expect(isCompletedListen(30_000, 48_000)).toBe(false);
    expect(isCompletedListen(95_000, 600_000)).toBe(true);
  });
});

describe('voice grammar', () => {
  const t = (s: string, ctx = {}) => parseVoiceCommand(s, ctx)?.type ?? null;
  it('parses navigation with filler and wake words', () => {
    expect(t('next')).toBe('next');
    expect(t('Uh, next one please')).toBe('next');
    expect(t('Hey Poddn, skip this')).toBe('next');
    expect(t('hey podden next')).toBe('next');
    expect(t('Hey pod in, like that')).toBe('like');
    expect(t('go back')).toBe('previous');
    expect(t('Pause')).toBe('pause');
    expect(t('keep going')).toBe('play');
    expect(t('play that again')).toBe('replay');
  });
  it('parses social actions', () => {
    expect(t('like that')).toBe('like');
    expect(t('I like this!')).toBe('like');
    expect(t('save it')).toBe('save');
    expect(t('follow them')).toBe('follow');
    expect(t("who's talking?")).toBe('who');
    expect(t('Who is this')).toBe('who');
    expect(t('reply')).toBe('reply');
    expect(t('I have a thought')).toBe('record');
  });
  it('is context aware while recording', () => {
    expect(t('stop')).toBe('pause');
    expect(t('stop', { recording: true })).toBe('stop_recording');
    expect(t('done', { recording: true })).toBe('stop_recording');
    expect(t('done')).toBe(null);
    expect(t('yes', { reviewing: true })).toBe('post');
    expect(t('post it', { reviewing: true })).toBe('post');
    expect(t('never mind')).toBe('cancel');
  });
  it('switches feeds and categories', () => {
    expect(parseVoiceCommand('play wins')).toEqual({ type: 'topic', topic: 'wins' });
    expect(parseVoiceCommand('play some tips')).toEqual({ type: 'topic', topic: 'tips' });
    expect(parseVoiceCommand('go to venting')).toEqual({ type: 'topic', topic: 'venting' });
    expect(parseVoiceCommand('play rants')).toEqual({ type: 'topic', topic: 'venting' });
    expect(parseVoiceCommand('wins')).toEqual({ type: 'topic', topic: 'wins' });
    expect(parseVoiceCommand('play technology')).toBe(null);
    expect(confirmationFor({ type: 'topic', topic: 'wins' })).toBe('Playing Wins.');
    expect(parseVoiceCommand('trending')).toEqual({ type: 'feed', mode: 'trending' });
    expect(parseVoiceCommand('switch to following')).toEqual({ type: 'feed', mode: 'following' });
    expect(parseVoiceCommand('faster')).toEqual({ type: 'speed', direction: 'up' });
    expect(parseVoiceCommand('what is the weather')).toBe(null);
  });
  it('matches category aliases', () => {
    expect(matchTopic('rant')?.slug).toBe('venting');
    expect(matchTopic('Advice')?.slug).toBe('tips');
    expect(matchTopic('win')?.slug).toBe('wins');
    expect(matchTopic('technology')).toBeUndefined();
    expect(matchTopic('xyzzy')).toBeUndefined();
  });
});

describe('categories + tags', () => {
  it('has five categories', () => {
    expect(TOPICS.map((t) => t.slug)).toEqual(['venting', 'tips', 'wins', 'questions', 'funny']);
  });
  it('funny: voice, aliases, narration', () => {
    expect(matchTopic('funny')?.slug).toBe('funny');
    expect(matchTopic('Funny moments')?.slug).toBe('funny');
    expect(matchTopic('laughs')?.slug).toBe('funny');
    expect(matchTopic('humor')?.slug).toBe('funny');
    expect(parseVoiceCommand('play funny')).toEqual({ type: 'topic', topic: 'funny' });
    expect(getTopic('funny')?.spoken).toBe('with something funny');
  });
  it('questions: voice, narration', () => {
    expect(matchTopic('question')?.slug).toBe('questions');
    expect(matchTopic('Questions')?.slug).toBe('questions');
    expect(parseVoiceCommand('play questions')).toEqual({ type: 'topic', topic: 'questions' });
    expect(getTopic('questions')?.spoken).toBe('with a question');
  });
  it('lists parent tags first (ages, then every kind of parent) and keeps the old topics as tags', () => {
    expect(TAGS.filter((t) => t.parent).map((t) => t.slug)).toEqual([
      'newborns', 'toddlers', 'teens', 'dads', 'moms', 'grandparents', 'stepparents', 'singleparents', 'foster', 'adoption', 'guardians',
    ]);
    expect(TAGS).toHaveLength(31);
    expect(matchTag('grandma')?.slug).toBe('grandparents');
    expect(matchTag('stepdad')?.slug).toBe('stepparents');
    expect(matchTag('kinship care')?.slug).toBe('guardians');
    expect(tagLabel('stepparents')).toBe('#Step-parents');
    expect(getTag('technology')?.name).toBe('Technology');
    expect(new Set(TAGS.map((t) => t.slug)).size).toBe(TAGS.length);
    for (const t of TAGS) expect(t.slug).toMatch(/^[a-z0-9-]{2,24}$/);
  });
  it('matches tag words', () => {
    expect(matchTag('toddler')?.slug).toBe('toddlers');
    expect(matchTag('Dad')?.slug).toBe('dads');
    expect(matchTag('mama')?.slug).toBe('moms');
  });
  it('cleans tag lists like the database', () => {
    expect(cleanTags([' Toddlers', 'moms', 'toddlers', 'made-up', '', null])).toEqual(['toddlers', 'moms']);
    expect(cleanTags(['newborns', 'toddlers', 'teens', 'dads', 'moms', 'food'])).toHaveLength(MAX_TAGS);
    expect(cleanTags(undefined)).toEqual([]);
    expect(tagLabel('dads')).toBe('#Dads');
  });
});

describe('glance + narrator', () => {
  const b = {
    title: 'I think we are entering an era where having an opinion is more valuable 🎤',
    transcript: null, topic: 'venting', duration_ms: 48_000,
    // A real name, if one ever reached a card, is never used: people are named by username.
    author: { display_name: 'Maya Okafor', handle: 'maya.talks' },
  };
  it('fits HUD constraints', () => {
    const g = toGlanceCard(b);
    expect(g.line1).toBe('@maya.talks · Venting');
    expect(g.line2.length).toBeLessThanOrEqual(GLANCE_LINE_MAX);
    expect(g.line2.endsWith('…')).toBe(true);
    expect(g.line2).not.toMatch(/🎤/u);
    expect(clip('short')).toBe('short');
  });
  it('announces blurbs', () => {
    expect(narratorIntro(b)).toBe('maya talks, venting. 48 seconds.');
    expect(narratorIntro({ ...b, topic: 'tips' })).toBe('maya talks, with a tip. 48 seconds.');
    expect(narratorIntro({ ...b, is_anonymous: true })).toBe('Someone anonymous, venting. 48 seconds.');
    expect(narratorIntro({ ...b, topic: null })).toBe('maya talks. 48 seconds.');
    expect(whoIsThis({ ...b, topic: 'wins' })).toBe('This is maya talks, with a win.');
  });
  it('names people by username only', () => {
    expect(nameOf({ handle: 'maya.talks' })).toBe('@maya.talks');
    expect(nameOf({ handle: 'maya.talks' }, true)).toBe('Anonymous');
    expect(nameOf({ handle: 'anonymous' })).toBe('Anonymous');
    expect(nameOf(null)).toBe('Anonymous');
    expect(spokenName('maya.talks')).toBe('maya talks');
    expect(spokenName('dad__of_3')).toBe('dad of 3');
    expect(MIN_AGE).toBe(16);
  });
});

describe('captions, waveform, pairing, time', () => {
  it('finds the active caption segment', () => {
    const segs = [{ start: 0, end: 1000, text: 'a' }, { start: 1000, end: 2500, text: 'b' }, { start: 3000, end: 4000, text: 'c' }];
    expect(activeSegmentIndex(segs, 0)).toBe(0);
    expect(activeSegmentIndex(segs, 1200)).toBe(1);
    expect(activeSegmentIndex(segs, 2800)).toBe(1);
    expect(activeSegmentIndex(segs, 3500)).toBe(2);
    expect(activeSegmentIndex([], 10)).toBe(-1);
  });
  it('synthesizes segments covering the duration', () => {
    const segs = synthesizeSegments('One two three. Four five six seven eight nine ten eleven twelve thirteen.', 10_000);
    expect(segs[0]!.text).toBe('One two three.');
    expect(segs.at(-1)!.end).toBe(10_000);
  });
  it('resamples and normalizes peaks', () => {
    expect(resamplePeaks([0.1, 0.9, 0.2, 0.4], 2)).toEqual([0.9, 0.4]);
    expect(normalizePeaks([0, 0.5])).toEqual([0.06, 1]);
    expect(meteringToLevel(0)).toBe(1);
    expect(meteringToLevel(-160)).toBe(0.05);
  });
  it('formats pairing codes for screens and speakers', () => {
    expect(displayPairingCode('482915')).toBe('482 915');
    expect(spokenPairingCode('482915')).toBe('4 8 2. 9 1 5');
    expect(pairingCodeSSML('482915')).toContain('<say-as interpret-as="digits">482</say-as>');
  });
  it('formats relative times', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    expect(timeAgo('2026-12-01T11:59:50Z', now)).toBe('now');
    expect(timeAgo('2026-12-01T11:40:00Z', now)).toBe('20m');
    expect(timeAgo('2026-11-30T12:00:00Z', now)).toBe('1d');
  });
});

describe('demo data', () => {
  it('builds consistent cards', () => {
    const blurbs = buildDemoBlurbs(new Date('2026-12-01T12:00:00Z'));
    expect(blurbs).toHaveLength(DEMO_BLURB_SEEDS.length);
    const anon = blurbs.find((b) => b.is_anonymous)!;
    expect(anon.author.id).toBeNull();
    const duet = blurbs.find((b) => b.is_duet)!;
    expect(duet.parent?.author_handle).toBe('maya.talks');
    for (const b of blurbs) {
      expect(b.transcript_segments.length).toBeGreaterThan(0);
      expect(b.waveform.length).toBeGreaterThan(10);
    }
    expect(new Set(DEMO_PROFILES.map((p) => p.handle)).size).toBe(DEMO_PROFILES.length);
  });
});

describe('handles', async () => {
  const { handleFormatProblem, normalizeHandle } = await import('../src/handles');
  it('normalizes and validates like the database', () => {
    expect(normalizeHandle('@Maya.Talks!')).toBe('maya.talks');
    expect(handleFormatProblem('maya.talks')).toBeNull();
    expect(handleFormatProblem('ab')).toMatch(/^Use 3–24/);
    expect(handleFormatProblem('12345')).toBe('Include at least one letter.');
    expect(handleFormatProblem('_maya')).toMatch(/^Can’t start/);
    expect(handleFormatProblem('ma..ya')).toBe('No double periods.');
    expect(handleFormatProblem('admin')).toBe('That username is reserved.');
    expect(handleFormatProblem('poddn_fan')).toBe('That username is reserved.');
  });
});

import { describe, expect, it } from 'vitest';
import { cleanTitle, heuristicEnricher } from '../src/ai/enrich';
import { heuristicTags, heuristicTitle, heuristicTopic } from '../src/ai/heuristics';
import { summarizeModeration } from '../src/ai/moderate';
import { buildSegments, toLanguageCode } from '../src/ai/segments';
import { pushCopy } from '../src/push';

describe('caption segments', () => {
  const words = [
    { word: 'Hey', start: 0, end: 0.4 },
    { word: 'quick', start: 0.8, end: 1.1 },
    { word: 'thought', start: 1.1, end: 1.5 },
    { word: 'I', start: 1.6, end: 1.7 },
    { word: 'think', start: 1.7, end: 1.9 },
    { word: 'it', start: 1.9, end: 2.0 },
    { word: 'works', start: 2.0, end: 2.4 },
    { word: 'Anyway', start: 3.6, end: 4.0 },
    { word: 'try', start: 4.0, end: 4.2 },
    { word: 'it', start: 4.2, end: 4.4 },
  ];
  it('keeps punctuation from the transcript and splits on sentences and pauses', () => {
    const segs = buildSegments('Hey, quick thought. I think it works. Anyway, try it.', words, 4500);
    expect(segs.map((s) => s.text)).toEqual(['Hey, quick thought.', 'I think it works.', 'Anyway, try it.']);
    expect(segs[0]).toMatchObject({ start: 0, end: 1500 });
    expect(segs[2]).toMatchObject({ start: 3600, end: 4400 });
  });
  it('keeps each word with its own timing, inside its segment', () => {
    const segs = buildSegments('Hey, quick thought. I think it works. Anyway, try it.', words, 4500);
    expect(segs[0]!.words).toEqual([
      { start: 0, end: 400, text: 'Hey,' }, { start: 800, end: 1100, text: 'quick' }, { start: 1100, end: 1500, text: 'thought.' },
    ]);
    for (const s of segs) {
      expect(s.words!.map((w) => w.text).join(' ')).toBe(s.text);
      for (const w of s.words!) {
        expect(w.start).toBeGreaterThanOrEqual(s.start);
        expect(w.end).toBeLessThanOrEqual(s.end);
        expect(w.end).toBeGreaterThanOrEqual(w.start);
      }
    }
    // Clipped to the pod: a word the recognizer timed past the end doesn't stick out.
    const over = buildSegments('a b', [{ word: 'a', start: 0, end: 0.2 }, { word: 'b', start: 0.3, end: 9 }], 1000);
    expect(over[0]!.words!.at(-1)).toEqual({ start: 300, end: 1000, text: 'b' });
    // No recognizer timings (text-only models): no words stored; clients estimate them.
    expect(buildSegments('One two three. Four five.', [], 5000).every((s) => s.words === undefined)).toBe(true);
  });
  it('splits long runs and long pauses even without punctuation', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ word: `w${i}`, start: i * 0.3, end: i * 0.3 + 0.25 }));
    const segs = buildSegments(many.map((w) => w.word).join(' '), many, 6000);
    expect(segs.every((s) => s.text.split(' ').length <= 9)).toBe(true);
    const ten = 'one two three four five six seven eight nine ten'.split(' ');
    const widow = buildSegments(`${ten.join(' ')}.`, ten.map((w, i) => ({ word: w, start: i * 0.3, end: i * 0.3 + 0.25 })), 3500);
    expect(widow.map((s) => s.text)).toEqual(['one two three four five six seven eight nine ten.']);
    const nums = buildSegments('I was twenty two. Then more.', [
      { word: 'I', start: 0, end: 0.1 }, { word: 'was', start: 0.1, end: 0.3 }, { word: '22', start: 0.3, end: 0.8 },
      { word: 'Then', start: 1, end: 1.2 }, { word: 'more', start: 1.2, end: 1.5 },
    ], 2000);
    expect(nums.map((s) => s.text)).toEqual(['I was twenty two.', 'Then more.']);
    const gap = buildSegments('a b', [{ word: 'a', start: 0, end: 0.2 }, { word: 'b', start: 2, end: 2.2 }], 2500);
    expect(gap).toHaveLength(2);
  });
  it('falls back to evenly timed segments without word timings', () => {
    const segs = buildSegments('One two three. Four five.', [], 5000);
    expect(segs.length).toBe(2);
    expect(segs.at(-1)!.end).toBe(5000);
    expect(buildSegments('', [], 5000)).toEqual([]);
  });
  it('maps language names to ISO codes', () => {
    expect(toLanguageCode('english')).toBe('en');
    expect(toLanguageCode('es')).toBe('es');
    expect(toLanguageCode('klingon')).toBeNull();
    expect(toLanguageCode(null)).toBeNull();
  });
});

describe('heuristic enrichment', () => {
  it('titles from the first sentence', () => {
    expect(heuristicTitle('So, your first business should be boring. Everybody wants an app.')).toBe('Your first business should be boring.');
    expect(heuristicTitle('')).toBeNull();
    const long = heuristicTitle('a'.repeat(30) + ' ' + 'b'.repeat(40) + ' ' + 'c'.repeat(40) + '.');
    expect(long!.length).toBeLessThanOrEqual(90);
  });
  it('picks a category by keyword', () => {
    expect(heuristicTopic('I am so exhausted. I can’t take another night of this, I’m losing my mind.')).toBe('venting');
    expect(heuristicTopic('Pro tip: what worked for us was a white noise machine. Try this.')).toBe('tips');
    expect(heuristicTopic('She finally slept through the night! So proud.')).toBe('wins');
    expect(heuristicTopic('Does anyone have any advice for teething? Is it normal for her to bite everything?')).toBe('questions');
    expect(heuristicTopic('So my toddler told the cashier I was the funniest. I laughed so hard, it cracked me up all day.')).toBe('funny');
    expect(heuristicTopic('hmm')).toBeNull();
  });
  it('picks tags by keyword, most mentioned first, at most 3, never Parenting', () => {
    expect(heuristicTags('My toddler had a tantrum at daycare. My husband, a great dad, stayed calm.')).toEqual(['toddlers', 'dads']);
    expect(heuristicTags('Baby, newborn, night feeds, mom life, picky eater, school, soccer, doctor')).toHaveLength(3);
    expect(heuristicTags('Parenting is hard. Parents, kids, family.')).toEqual([]);
    expect(heuristicTags('')).toEqual([]);
  });
  it('cleans model titles', () => {
    expect(cleanTitle('  "Opinions beat audiences"  ')).toBe('Opinions beat audiences');
    expect(cleanTitle('')).toBeNull();
  });
  it('heuristic enricher uses caption when transcript has no sentence', async () => {
    const e = await heuristicEnricher().enrich({ transcript: 'cooking recipes and food', caption: 'Dinner tips' });
    expect(e.topic).toBe('tips');
    expect(e.tags).toEqual(['food']);
    expect(e.source).toBe('heuristic');
  });
});

describe('moderation summary', () => {
  it('removes only never-acceptable categories', () => {
    const remove = summarizeModeration('m', { 'harassment/threatening': true, harassment: true, violence: false }, { 'harassment/threatening': 0.91, harassment: 0.95, violence: 0.1 });
    expect(remove).toMatchObject({ flagged: true, remove: true, categories: ['harassment', 'harassment/threatening'] });
    expect(Object.keys(remove.top_scores)[0]).toBe('harassment');
    const keep = summarizeModeration('m', { 'self-harm/intent': true }, { 'self-harm/intent': 0.7 });
    expect(keep).toMatchObject({ flagged: true, remove: false });
    expect(summarizeModeration('m', {}, {})).toMatchObject({ flagged: false, remove: false });
  });
});

describe('push copy', () => {
  it('names the actor and quotes the blurb', () => {
    expect(pushCopy({ type: 'reply', actor_name: 'Maya', blurb_title: 'Opinions > audiences', message: null }))
      .toEqual({ title: 'Maya replied with their voice', body: '“Opinions > audiences”' });
    expect(pushCopy({ type: 'follow', actor_name: null, blurb_title: null, message: null })).toEqual({ title: 'Someone followed you' });
  });
  it('sends moderation notices verbatim', () => {
    expect(pushCopy({ type: 'moderation', actor_name: null, blurb_title: null, message: 'Your blurb was removed.' }))
      .toEqual({ title: 'Poddn', body: 'Your blurb was removed.' });
  });
});

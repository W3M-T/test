import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { type Budget, createBudget } from '../src/ai/budget';
import type { Enricher } from '../src/ai/enrich';
import type { Moderator } from '../src/ai/moderate';
import type { Transcriber } from '../src/ai/transcribe';
import { deleteAccountJob } from '../src/jobs/deleteAccount';
import { deleteAudioJob } from '../src/jobs/deleteAudio';
import { avatarPath, moderateCommentJob, moderateProfileJob } from '../src/jobs/moderateText';
import { publishAudioJob, quarantineAudioJob } from '../src/jobs/moveAudio';
import { HOLD_MESSAGE, processAudioJob } from '../src/jobs/processAudio';
import { splitLanes } from '../src/jobs/lanes';
import { JobRunner } from '../src/jobs/runner';
import { buildMessages, startPushSender } from '../src/push';
import { createBlurbStore, createJobQueue, type JobRow } from '../src/supabase';
import { fakeSupabase, makeClip, tempDir } from './helpers';

const BLURB = '10000000-0000-0000-0000-000000000001';
const AUTHOR = '00000000-0000-0000-0000-00000000000a';
const RAW = `${AUTHOR}/${BLURB}.m4a`;
const TEXT = 'Your first business should be boring. Lawn care works.';

let clipCache: Buffer | null = null;
async function clip(): Promise<Buffer> {
  if (clipCache) return clipCache;
  const dir = await tempDir();
  const p = join(dir, 'in.wav');
  await makeClip(p, { lead: 0.5, body: 4, tail: 0.5 });
  clipCache = await readFile(p);
  return clipCache;
}

function countingTranscriber(): Transcriber & { calls: number } {
  const t = {
    calls: 0,
    async transcribe(_path: string, durationMs: number) {
      t.calls++;
      return { text: TEXT, language: 'en', model: 'fake', segments: [{ start: 0, end: durationMs, text: TEXT }] };
    },
  };
  return t;
}
const transcriber = countingTranscriber();
const cleanModerator: Moderator = { async moderate() { return { model: 'fake', flagged: false, remove: false, categories: [], top_scores: {} }; } };
const flaggingModerator: Moderator = {
  async moderate() { return { model: 'fake', flagged: true, remove: false, categories: ['harassment'], top_scores: { harassment: 0.71 } }; },
};
const removingModerator: Moderator = {
  async moderate() { return { model: 'fake', flagged: true, remove: true, categories: ['harassment/threatening'], top_scores: { 'harassment/threatening': 0.97 } }; },
};
const brokenModerator: Moderator = { async moderate() { throw new Error('moderation 503'); } };
const enricher: Enricher = { async enrich() { return { title: 'Start boring', topic: 'tips', tags: ['business', 'money'], source: 'openai' }; } };
const overBudget: Budget = { async allow() { return false; }, async record() {} };
const job = (over: Partial<JobRow> = {}): JobRow => ({
  id: 1, type: 'process_audio', blurb_id: BLURB, payload: {}, status: 'running', attempts: 1, max_attempts: 3, ...over,
});
const baseBlurb = {
  id: BLURB, author_id: AUTHOR, raw_path: RAW, audio_path: null, audio_bucket: 'audio', title: null, caption: null, topic: 'venting', tags: [] as string[],
  status: 'processing', duration_ms: 5000, is_anonymous: false, transcript: null, transcript_segments: null, language: null,
};
async function setup(blurb: Record<string, unknown> = {}) {
  return fakeSupabase({ blurbs: [{ ...baseBlurb, ...blurb }], files: { [`uploads/${RAW}`]: await clip() } });
}
const moderationEvents = (fake: ReturnType<typeof fakeSupabase>) => fake.rpcCalls.filter((c) => c.name === 'log_moderation_event');

describe('process_audio job', () => {
  it('publishes a clean blurb to the public bucket and cleans up the raw upload', async () => {
    const fake = await setup();
    const outcome = await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: cleanModerator, enricher });
    expect(outcome).toBe('ready');
    const row = fake.blurbs.get(BLURB)!;
    expect(row).toMatchObject({
      status: 'ready',
      audio_bucket: 'audio',
      audio_path: `blurbs/${BLURB}.m4a`,
      audio_url: `https://cdn.test/storage/v1/object/public/audio/blurbs/${BLURB}.m4a`,
      transcript: TEXT,
      title: 'Start boring', // filled because the author left it blank
      topic: 'venting', // the author's choice wins over the suggestion
      tags: ['business', 'money'], // filled because the author picked none
      language: 'en',
      held_reason: null,
    });
    expect(row.duration_ms as number).toBeGreaterThan(3800);
    expect((row.waveform as number[]).length).toBe(64);
    expect(fake.files.has(`audio/blurbs/${BLURB}.m4a`)).toBe(true);
    expect(fake.files.has(`quarantine/blurbs/${BLURB}.m4a`)).toBe(false);
    expect(fake.files.has(`uploads/${RAW}`)).toBe(false);
    expect(moderationEvents(fake)).toHaveLength(0);
  }, 60_000);

  it('keeps the tags the author picked', async () => {
    const fake = await setup({ tags: ['toddlers'], topic: null });
    await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: cleanModerator, enricher });
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'ready', topic: 'tips', tags: ['toddlers'] });
  }, 60_000);

  it('screens the caption and title together with the transcript', async () => {
    const fake = await setup({ caption: 'my caption', title: 'my title' });
    const seen: string[] = [];
    const spy: Moderator = { async moderate(text) { seen.push(text); return cleanModerator.moderate(text); } };
    await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: spy, enricher });
    expect(seen[0]).toContain('my title');
    expect(seen[0]).toContain('my caption');
    expect(seen[0]).toContain(TEXT);
  }, 60_000);

  it('removes severe violations: audio quarantined, author told, event logged', async () => {
    const fake = await setup();
    const outcome = await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: removingModerator, enricher });
    expect(outcome).toBe('removed');
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'removed', removed_reason: 'moderation', audio_bucket: 'quarantine', audio_url: null });
    expect(fake.files.has(`quarantine/blurbs/${BLURB}.m4a`)).toBe(true);
    expect(fake.files.has(`audio/blurbs/${BLURB}.m4a`)).toBe(false);
    const [ev] = moderationEvents(fake);
    expect(ev?.args).toMatchObject({ p_target_type: 'blurb', p_target_id: BLURB, p_action: 'auto_remove', p_reason: 'harassment/threatening' });
    expect(String(ev?.args.p_message)).toMatch(/removed.*safety@poddn\.com/);
  }, 60_000);

  it('holds flagged-but-not-severe blurbs for a human', async () => {
    const fake = await setup();
    expect(await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: flaggingModerator, enricher })).toBe('held');
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'held', held_reason: 'flagged', audio_bucket: 'quarantine', audio_url: null });
    expect(moderationEvents(fake)[0]?.args).toMatchObject({ p_action: 'auto_hold', p_reason: 'flagged', p_message: HOLD_MESSAGE });
  }, 60_000);

  it('fails closed with no moderation provider', async () => {
    const fake = await setup();
    expect(await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: null, enricher })).toBe('held');
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'held', held_reason: 'moderation_unavailable', audio_bucket: 'quarantine' });
    expect(fake.files.has(`audio/blurbs/${BLURB}.m4a`)).toBe(false);
  }, 60_000);

  it('over the AI budget: skips paid calls and holds', async () => {
    const fake = await setup();
    const t = countingTranscriber();
    expect(await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber: t, moderator: cleanModerator, enricher, budget: overBudget })).toBe('held');
    expect(t.calls).toBe(0);
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'held', held_reason: 'over_budget' });
  }, 60_000);

  it('retries a moderation outage, then holds on the final attempt', async () => {
    const fake = await setup();
    const deps = { store: createBlurbStore(fake.db), transcriber, moderator: brokenModerator, enricher };
    await expect(processAudioJob(job({ attempts: 1 }), deps)).rejects.toThrow(/moderation 503/);
    expect(fake.blurbs.get(BLURB)!.status).toBe('processing');
    expect(await processAudioJob(job({ attempts: 3 }), deps)).toBe('held');
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'held', held_reason: 'moderation_error' });
  }, 60_000);

  it('checkpoints the transcript so a retry never pays for transcription twice (B10)', async () => {
    const fake = await setup();
    const t = countingTranscriber();
    const deps = { store: createBlurbStore(fake.db), transcriber: t, moderator: brokenModerator, enricher };
    await expect(processAudioJob(job({ attempts: 1 }), deps)).rejects.toThrow();
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'processing', transcript: TEXT, language: 'en' });
    expect(await processAudioJob(job({ attempts: 2 }), { ...deps, moderator: cleanModerator })).toBe('ready');
    expect(t.calls).toBe(1);
  }, 60_000);

  it('retries a transcription outage, then holds (nothing to screen) on the final attempt', async () => {
    const fake = await setup();
    const broken: Transcriber = { async transcribe() { throw new Error('503'); } };
    const deps = { store: createBlurbStore(fake.db), transcriber: broken, moderator: cleanModerator, enricher };
    await expect(processAudioJob(job({ attempts: 1 }), deps)).rejects.toThrow('503');
    expect(await processAudioJob(job({ attempts: 3 }), deps)).toBe('held');
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'held', held_reason: 'no_transcript', transcript: null, transcript_segments: [] });
  }, 60_000);

  it('marks unreadable uploads failed without retrying, and tells the author', async () => {
    const fake = fakeSupabase({
      blurbs: [baseBlurb], files: { [`uploads/${RAW}`]: Buffer.from('not audio at all') },
      // mark_processing_failed(): failed if still processing + notification + upload cleanup job.
      rpc: { mark_processing_failed: (a) => { fake.blurbs.set(BLURB, { ...fake.blurbs.get(BLURB)!, status: 'failed', processing_error: a.p_error }); return true; } },
    });
    const outcome = await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: cleanModerator, enricher });
    expect(outcome).toBe('failed');
    expect(fake.blurbs.get(BLURB)!.status).toBe('failed');
    expect(String(fake.blurbs.get(BLURB)!.processing_error)).toMatch(/Could not read the recording/);
    const call = fake.rpcCalls.find((c) => c.name === 'mark_processing_failed');
    expect(call?.args).toMatchObject({ p_id: BLURB });
    expect(String(call?.args.p_user_reason)).toMatch(/Could not read the recording/);
  });

  it('does not resurrect a pod deleted or removed while it was processing', async () => {
    const fake = await setup();
    // The author deletes it while moderation runs.
    const slow: Moderator = {
      async moderate(text) {
        fake.blurbs.set(BLURB, { ...fake.blurbs.get(BLURB)!, status: 'removed', removed_reason: 'author' });
        return cleanModerator.moderate(text);
      },
    };
    expect(await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: slow, enricher })).toBe('skipped');
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'removed', removed_reason: 'author' });
    expect(fake.blurbs.get(BLURB)!.audio_url).toBeUndefined();
    expect(fake.files.has(`audio/blurbs/${BLURB}.m4a`)).toBe(false);
    expect(fake.files.has(`uploads/${RAW}`)).toBe(false);
  }, 60_000);

  it('deletes its upload when the pod is removed between the upload and the final write', async () => {
    const fake = await setup();
    const store = createBlurbStore(fake.db);
    const racing = {
      ...store,
      async upload(bucket: string, path: string, data: Buffer, type: string) {
        await store.upload(bucket, path, data, type);
        fake.blurbs.set(BLURB, { ...fake.blurbs.get(BLURB)!, status: 'removed', removed_reason: 'moderator' });
      },
    };
    expect(await processAudioJob(job(), { store: racing, transcriber, moderator: cleanModerator, enricher })).toBe('skipped');
    expect(fake.blurbs.get(BLURB)).toMatchObject({ status: 'removed', removed_reason: 'moderator' });
    expect(fake.blurbs.get(BLURB)!.audio_url).toBeUndefined();
    expect(fake.files.has(`audio/blurbs/${BLURB}.m4a`)).toBe(false);
    expect(moderationEvents(fake)).toHaveLength(0);
  }, 60_000);

  it('screens a caption edited during processing again, and keeps the author\'s edits', async () => {
    const fake = await setup({ caption: 'nice caption' });
    const seen: string[] = [];
    const picky: Moderator = {
      async moderate(text) {
        seen.push(text);
        if (seen.length === 1) {
          // The author edits the caption, title and category after the first screening.
          fake.blurbs.set(BLURB, { ...fake.blurbs.get(BLURB)!, caption: 'offensive caption', title: 'My own title', topic: 'wins' });
        }
        return text.includes('offensive') ? flaggingModerator.moderate(text) : cleanModerator.moderate(text);
      },
    };
    expect(await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: picky, enricher })).toBe('held');
    expect(seen).toHaveLength(2);
    expect(seen[1]).toContain('offensive caption');
    expect(seen[1]).toContain('My own title');
    expect(fake.blurbs.get(BLURB)).toMatchObject({
      status: 'held', held_reason: 'flagged', audio_bucket: 'quarantine', caption: 'offensive caption', title: 'My own title', topic: 'wins',
    });
    expect(fake.files.has(`audio/blurbs/${BLURB}.m4a`)).toBe(false);
    expect(fake.files.has(`quarantine/blurbs/${BLURB}.m4a`)).toBe(true);
  }, 60_000);

  it('skips blurbs that are no longer processing', async () => {
    const fake = fakeSupabase({ blurbs: [{ ...baseBlurb, status: 'removed' }] });
    expect(await processAudioJob(job(), { store: createBlurbStore(fake.db), transcriber, moderator: cleanModerator, enricher })).toBe('skipped');
  });
});

describe('AI budget', () => {
  it('caches spend, blocks at the cap and records usage', async () => {
    let spend = 24.9;
    const calls: string[] = [];
    const budget = createBudget(async <T,>(name: string) => {
      calls.push(name);
      return (name === 'ai_spend_today' ? spend : null) as T;
    }, 25, { cacheMs: 60_000 });
    expect(await budget.allow()).toBe(true);
    await budget.record('openai', 'transcribe', 20, 0.12); // local estimate crosses the cap
    expect(await budget.allow()).toBe(false);
    expect(calls.filter((c) => c === 'ai_spend_today')).toHaveLength(1);
    expect(calls).toContain('record_ai_usage');
    spend = 0;
    expect(await createBudget(async <T,>() => 0 as T, 0).allow()).toBe(true); // 0 = no cap
  });
});

describe('text moderation jobs', () => {
  it('hides flagged comments and tells the author', async () => {
    const fake = fakeSupabase({ comments: [{ id: 'c1', body: 'nasty', author_id: AUTHOR, hidden_at: null }] });
    const out = await moderateCommentJob(job({ type: 'moderate_comment', blurb_id: null, payload: { comment_id: 'c1' } }),
      { store: createBlurbStore(fake.db), moderator: flaggingModerator });
    expect(out).toBe('hidden');
    expect(fake.tables.comments!.get('c1')!.hidden_at).toBeTruthy();
    expect(moderationEvents(fake)[0]?.args).toMatchObject({ p_target_type: 'comment', p_target_id: 'c1', p_action: 'auto_remove' });
  });

  it('leaves clean comments alone and skips without a provider', async () => {
    const fake = fakeSupabase({ comments: [{ id: 'c1', body: 'nice', author_id: AUTHOR, hidden_at: null }] });
    const j = job({ type: 'moderate_comment', blurb_id: null, payload: { comment_id: 'c1' } });
    expect(await moderateCommentJob(j, { store: createBlurbStore(fake.db), moderator: cleanModerator })).toBe('clean');
    expect(await moderateCommentJob(j, { store: createBlurbStore(fake.db), moderator: null })).toBe('skipped');
    expect(fake.tables.comments!.get('c1')!.hidden_at).toBeNull();
  });

  it('clears only the offending profile field', async () => {
    const fake = fakeSupabase({ profiles: [{ id: AUTHOR, handle: 'maya', display_name: 'Maya', bio: 'offensive bio' }] });
    const picky: Moderator = {
      async moderate(text) {
        return text.includes('offensive') ? flaggingModerator.moderate(text) : cleanModerator.moderate(text);
      },
    };
    const out = await moderateProfileJob(job({ type: 'moderate_profile', blurb_id: null, payload: { profile_id: AUTHOR } }),
      { store: createBlurbStore(fake.db), moderator: picky });
    expect(out).toBe('cleared');
    expect(fake.tables.profiles!.get(AUTHOR)).toMatchObject({ display_name: 'Maya', bio: null });
    expect(moderationEvents(fake)[0]?.args).toMatchObject({ p_target_type: 'profile', p_action: 'auto_remove' });
    expect(fake.rpcCalls.find((c) => c.name === 'clear_flagged_handle')).toBeUndefined();
  });

  it('screens profile links when a link change queued the job, and removes flagged ones', async () => {
    const row = { id: AUTHOR, handle: 'maya', display_name: 'maya', bio: 'Mom of two', website: 'https://offensive-site.example/x', socials: { instagram: 'https://www.instagram.com/maya.talks' } };
    const seen: string[] = [];
    const picky: Moderator = {
      async moderate(text) {
        seen.push(text);
        return text.includes('offensive') ? flaggingModerator.moderate(text) : cleanModerator.moderate(text);
      },
    };
    // A job from a bio or photo change doesn't read the links at all.
    const untouched = fakeSupabase({ profiles: [{ ...row }] });
    expect(await moderateProfileJob(job({ type: 'moderate_profile', blurb_id: null, payload: { profile_id: AUTHOR } }),
      { store: createBlurbStore(untouched.db), moderator: picky })).toBe('clean');
    expect(untouched.tables.profiles!.get(AUTHOR)).toMatchObject({ website: row.website });
    expect(seen.some((t) => t.includes('instagram'))).toBe(false);

    const fake = fakeSupabase({ profiles: [{ ...row }] });
    const out = await moderateProfileJob(job({ type: 'moderate_profile', blurb_id: null, payload: { profile_id: AUTHOR, links: true } }),
      { store: createBlurbStore(fake.db), moderator: picky });
    expect(out).toBe('cleared');
    expect(seen).toContain('offensive site example x\ninstagram com maya talks');
    expect(fake.tables.profiles!.get(AUTHOR)).toMatchObject({ website: null, socials: {}, bio: 'Mom of two' });
    expect(moderationEvents(fake)[0]?.args).toMatchObject({ p_target_type: 'profile', p_details: { fields: ['website', 'socials'] } });

    const clean = fakeSupabase({ profiles: [{ ...row, website: 'https://mayatalks.com' }] });
    expect(await moderateProfileJob(job({ type: 'moderate_profile', blurb_id: null, payload: { profile_id: AUTHOR, links: true } }),
      { store: createBlurbStore(clean.db), moderator: picky })).toBe('clean');
    expect(clean.tables.profiles!.get(AUTHOR)).toMatchObject({ website: 'https://mayatalks.com', socials: row.socials });
  });

  it('screens the username and replaces a flagged one', async () => {
    const fake = fakeSupabase({
      profiles: [{ id: AUTHOR, handle: 'offensive_name', display_name: 'offensive_name', bio: 'Mom of two' }],
      rpc: { clear_flagged_handle: () => 'user1a2b3c4d' },
    });
    const seen: string[] = [];
    const picky: Moderator = {
      async moderate(text) {
        seen.push(text);
        return text.includes('offensive') ? flaggingModerator.moderate(text) : cleanModerator.moderate(text);
      },
    };
    const out = await moderateProfileJob(job({ type: 'moderate_profile', blurb_id: null, payload: { profile_id: AUTHOR } }),
      { store: createBlurbStore(fake.db), moderator: picky });
    expect(out).toBe('cleared');
    expect(seen).toContain('offensive name'); // separators read as spaces
    expect(fake.rpcCalls.find((c) => c.name === 'clear_flagged_handle')?.args).toEqual({ p_profile_id: AUTHOR, p_handle: 'offensive_name' });
    expect(fake.tables.profiles!.get(AUTHOR)).toMatchObject({ bio: 'Mom of two' });
    const ev = moderationEvents(fake)[0]?.args;
    expect(ev).toMatchObject({ p_target_type: 'profile', p_action: 'auto_remove', p_reason: 'harassment' });
    expect(String(ev?.p_message)).toMatch(/username was changed to @user1a2b3c4d/);
  });
});

describe('profile photo moderation', () => {
  const url = `https://cdn.test/storage/v1/object/public/avatars/${AUTHOR}/1733400000000.jpg`;
  const pj = () => job({ type: 'moderate_profile', blurb_id: null, payload: { profile_id: AUTHOR } });
  const photoModerator = (flag: boolean, seen: string[] = []): Moderator => ({
    ...cleanModerator,
    async moderateImage(u) {
      seen.push(u);
      return flag ? { model: 'fake', flagged: true, remove: false, categories: ['sexual'], top_scores: { sexual: 0.9 } } : cleanModerator.moderate('');
    },
  });

  it('removes a flagged photo, deletes the file and tells the person', async () => {
    const fake = fakeSupabase({
      profiles: [{ id: AUTHOR, handle: 'maya', display_name: 'Maya', bio: 'Mom of two', avatar_url: url }],
      files: { [`avatars/${AUTHOR}/1733400000000.jpg`]: Buffer.from('img') },
    });
    const seen: string[] = [];
    expect(await moderateProfileJob(pj(), { store: createBlurbStore(fake.db), moderator: photoModerator(true, seen) })).toBe('cleared');
    expect(seen).toEqual([url]);
    expect(fake.tables.profiles!.get(AUTHOR)).toMatchObject({ avatar_url: null, bio: 'Mom of two', display_name: 'Maya' });
    expect(fake.files.has(`avatars/${AUTHOR}/1733400000000.jpg`)).toBe(false);
    expect(moderationEvents(fake)[0]?.args).toMatchObject({ p_target_type: 'profile', p_action: 'auto_remove', p_reason: 'sexual' });
  });

  it('keeps a clean photo, and skips photos when the provider can only read text', async () => {
    const fake = fakeSupabase({ profiles: [{ id: AUTHOR, handle: 'maya', display_name: 'maya', bio: null, avatar_url: url }] });
    expect(await moderateProfileJob(pj(), { store: createBlurbStore(fake.db), moderator: photoModerator(false) })).toBe('clean');
    // The photo is skipped; the username is still screened (text).
    expect(await moderateProfileJob(pj(), { store: createBlurbStore(fake.db), moderator: cleanModerator })).toBe('clean');
    expect(fake.tables.profiles!.get(AUTHOR)!.avatar_url).toBe(url);
  });

  it('reads the storage path from a public avatar URL', () => {
    expect(avatarPath(url)).toBe(`${AUTHOR}/1733400000000.jpg`);
    expect(avatarPath('https://elsewhere.test/pic.jpg')).toBeNull();
  });
});

describe('quarantine / publish audio', () => {
  const path = `blurbs/${BLURB}.m4a`;
  it('moves removed audio out of the public bucket', async () => {
    const fake = fakeSupabase({
      blurbs: [{ ...baseBlurb, status: 'removed', audio_bucket: 'audio', audio_path: path, audio_url: 'x', video_path: `blurbs/${BLURB}/k1.mp4`, video_url: 'v', video_key: 'k1' }],
      files: { [`audio/${path}`]: Buffer.from('a'), [`videos/blurbs/${BLURB}/k1.mp4`]: Buffer.from('v') },
    });
    expect(await quarantineAudioJob(job({ type: 'quarantine_audio' }), { store: createBlurbStore(fake.db) })).toBe('moved');
    expect(fake.files.has(`audio/${path}`)).toBe(false);
    expect(fake.files.has(`quarantine/${path}`)).toBe(true);
    expect(fake.files.has(`videos/blurbs/${BLURB}/k1.mp4`)).toBe(false);
    expect(fake.blurbs.get(BLURB)).toMatchObject({ audio_bucket: 'quarantine', audio_url: null, video_path: null, video_url: null, video_key: null });
  });

  it('publishes approved audio and flips the blurb to ready', async () => {
    const fake = fakeSupabase({
      blurbs: [{ ...baseBlurb, status: 'held', audio_bucket: 'quarantine', audio_path: path }],
      files: { [`quarantine/${path}`]: Buffer.from('a') },
    });
    expect(await publishAudioJob(job({ type: 'publish_audio' }), { store: createBlurbStore(fake.db) })).toBe('published');
    expect(fake.files.has(`audio/${path}`)).toBe(true);
    expect(fake.blurbs.get(BLURB)).toMatchObject({
      status: 'ready', audio_bucket: 'audio', audio_url: `https://cdn.test/storage/v1/object/public/audio/${path}`, held_reason: null,
    });
  });

  it('does not publish something removed again before the job ran', async () => {
    const fake = fakeSupabase({ blurbs: [{ ...baseBlurb, status: 'removed', audio_bucket: 'quarantine', audio_path: path }] });
    expect(await publishAudioJob(job({ type: 'publish_audio' }), { store: createBlurbStore(fake.db) })).toBe('skipped');
  });
});

describe('delete_account job', () => {
  it('purges every bucket, then deletes the user', async () => {
    const fake = fakeSupabase({
      files: {
        [`audio/blurbs/${BLURB}.m4a`]: Buffer.from('a'),
        [`quarantine/blurbs/b2.m4a`]: Buffer.from('q'),
        [`uploads/${AUTHOR}/leftover.m4a`]: Buffer.from('u'),
        [`avatars/${AUTHOR}/avatar-1.jpg`]: Buffer.from('i'),
        [`videos/blurbs/${BLURB}/k1.mp4`]: Buffer.from('v'),
        'audio/blurbs/someone-else.m4a': Buffer.from('keep'),
      },
      rpc: {
        account_storage_paths: () => ({
          audio: [`blurbs/${BLURB}.m4a`, 'blurbs/b2.m4a'],
          uploads: [`${AUTHOR}/leftover.m4a`],
          avatars: [`${AUTHOR}/avatar-1.jpg`],
          videos: [`blurbs/${BLURB}/k1.mp4`],
        }),
        finish_account_deletion: () => true,
      },
    });
    const out = await deleteAccountJob(job({ type: 'delete_account', blurb_id: null, payload: { user_id: AUTHOR } }), { store: createBlurbStore(fake.db) });
    expect(out).toBe('deleted');
    expect([...fake.files.keys()]).toEqual(['audio/blurbs/someone-else.m4a']);
    expect(fake.rpcCalls.map((c) => c.name)).toEqual(['account_storage_paths', 'finish_account_deletion']);
  });
});

describe('push sender', () => {
  it('builds one message per device and claims via the RPC', async () => {
    const items = [
      { notification_id: 'n1', user_id: 'u', type: 'moderation' as const, message: 'Your blurb was removed.', actor_name: null,
        blurb_id: 'b', blurb_title: null, tokens: ['t1', 't2'] },
    ];
    expect(buildMessages(items)).toEqual([
      { to: 't1', title: 'Poddn', body: 'Your blurb was removed.', sound: 'default', data: { type: 'moderation', blurb_id: 'b', notification_id: 'n1' } },
      { to: 't2', title: 'Poddn', body: 'Your blurb was removed.', sound: 'default', data: { type: 'moderation', blurb_id: 'b', notification_id: 'n1' } },
    ]);
    const fake = fakeSupabase({ rpc: { claim_push_batch: () => items } });
    const sent: unknown[] = [];
    const fetchImpl = (async (_url: string, init: { body: string }) => {
      sent.push(...JSON.parse(init.body));
      return new Response(JSON.stringify({ data: [{ status: 'ok' }, { status: 'ok' }] }), { status: 200 });
    }) as unknown as typeof fetch;
    const push = startPushSender(fake.db, { intervalMs: 60_000, accessToken: null, fetchImpl });
    await push.sendBatch();
    await push.stop();
    expect(sent).toHaveLength(2);
    expect(fake.rpcCalls[0]).toMatchObject({ name: 'claim_push_batch', args: { p_limit: 200 } });
  });
});

describe('job runner', () => {
  it('completes successful jobs and fail_job()s transient errors for retry', async () => {
    const fake = fakeSupabase({
      blurbs: [baseBlurb],
      files: { [`uploads/${RAW}`]: await clip() },
      jobs: [{ id: 7, type: 'process_audio', blurb_id: BLURB, payload: {}, attempts: 0, max_attempts: 3 }],
    });
    fake.failures.download = true; // storage outage → transient
    const store = createBlurbStore(fake.db);
    const errors: unknown[] = [];
    const runner = new JobRunner({
      queue: createJobQueue(fake.db), workerId: 'test', concurrency: 1, pollIntervalMs: 10,
      onError: (err) => errors.push(err),
      handlers: { process_audio: (j) => processAudioJob(j, { store, transcriber, moderator: cleanModerator, enricher }) },
    });
    expect(await runner.tick()).toBe(true);
    const fail = fake.rpcCalls.find((c) => c.name === 'fail_job');
    expect(fail?.args).toMatchObject({ p_id: 7 });
    expect(String(fail?.args.p_error)).toMatch(/storage unavailable/);
    expect(errors).toHaveLength(1); // reported (e.g. to Sentry)
    expect(fake.blurbs.get(BLURB)!.status).toBe('processing'); // left for the retry
    expect(fake.rpcCalls.find((c) => c.name === 'claim_job')?.args).toEqual({ p_worker: 'test', p_types: ['process_audio'] });

    // Retry succeeds once storage is back.
    fake.failures.download = false;
    (fake as unknown as { db: { rpc: Function } }).db.rpc = (async (name: string, args: Record<string, unknown>) => {
      fake.rpcCalls.push({ name, args });
      if (name === 'claim_job') return { data: [{ id: 7, type: 'process_audio', blurb_id: BLURB, payload: {}, status: 'running', attempts: 2, max_attempts: 3 }], error: null };
      return { data: null, error: null };
    }) as never;
    expect(await runner.tick()).toBe(true);
    expect(fake.rpcCalls.filter((c) => c.name === 'complete_job')).toHaveLength(1);
    // Only the worker holding the job may finish it.
    expect(fake.rpcCalls.find((c) => c.name === 'complete_job')?.args).toEqual({ p_id: 7, p_worker: 'test' });
    expect(fail?.args).toMatchObject({ p_worker: 'test' });
    expect(fake.blurbs.get(BLURB)!.status).toBe('ready');
    expect(runner.status).toMatchObject({ processed: 1, failed: 1, in_flight: 0 });
  }, 60_000);

  it('reports an empty queue and fails unknown job types', async () => {
    const fake = fakeSupabase({ jobs: [{ id: 9, type: 'mystery', blurb_id: null, payload: {}, attempts: 0, max_attempts: 3 }] });
    const runner = new JobRunner({ queue: createJobQueue(fake.db), workerId: 'w', concurrency: 1, pollIntervalMs: 10, handlers: { mystery2: async () => {} } });
    expect(await runner.tick()).toBe(true);
    expect(fake.rpcCalls.find((c) => c.name === 'fail_job')?.args).toMatchObject({ p_id: 9 });
    expect(await runner.tick()).toBe(false);
  });

  it('runs share-video renders in their own lane, so new pods never wait behind them', async () => {
    const noop = async () => {};
    const lanes = splitLanes({ process_audio: noop, moderate_comment: noop, delete_account: noop, render_video: noop });
    expect(Object.keys(lanes.pods).sort()).toEqual(['delete_account', 'moderate_comment', 'process_audio']);
    expect(Object.keys(lanes.video)).toEqual(['render_video']);

    const fake = fakeSupabase();
    const queue = createJobQueue(fake.db);
    const pods = new JobRunner({ queue, workerId: 'w', lane: 'pods', concurrency: 1, pollIntervalMs: 10, handlers: lanes.pods });
    const video = new JobRunner({ queue, workerId: 'w', lane: 'video', concurrency: 1, pollIntervalMs: 10, handlers: lanes.video });
    await pods.tick();
    await video.tick();
    const claimed = fake.rpcCalls.filter((c) => c.name === 'claim_job').map((c) => c.args.p_types as string[]);
    expect(claimed[0]).not.toContain('render_video');
    expect(claimed[0]).toContain('process_audio');
    expect(claimed[1]).toEqual(['render_video']);
  });

  it('start/stop drains cleanly', async () => {
    const fake = fakeSupabase();
    const runner = new JobRunner({ queue: createJobQueue(fake.db), workerId: 'w', concurrency: 2, pollIntervalMs: 50, handlers: { process_audio: async () => {} } });
    runner.start();
    await new Promise((r) => setTimeout(r, 120));
    await runner.stop();
    expect(runner.status.running).toBe(false);
    expect(fake.rpcCalls.filter((c) => c.name === 'claim_job').length).toBeGreaterThanOrEqual(2);
  });
});

describe('delete_audio job', () => {
  it('removes processed audio from both buckets, the raw upload and every share video', async () => {
    const fake = fakeSupabase({
      blurbs: [{ ...baseBlurb, status: 'removed', audio_path: `blurbs/${BLURB}.m4a` }],
      files: {
        [`audio/blurbs/${BLURB}.m4a`]: Buffer.from('x'),
        [`quarantine/blurbs/${BLURB}.m4a`]: Buffer.from('q'),
        [`uploads/${RAW}`]: Buffer.from('y'),
        [`videos/blurbs/${BLURB}/k1.mp4`]: Buffer.from('v1'),
        [`videos/blurbs/${BLURB}/k2.mp4`]: Buffer.from('v2'),
      },
    });
    await deleteAudioJob(job({ type: 'delete_audio' }), { store: createBlurbStore(fake.db) });
    expect(fake.files.size).toBe(0);
  });
});

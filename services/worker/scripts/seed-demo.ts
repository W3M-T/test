/**
 * Seeds a real Supabase project with the demo voices so a fresh deployment isn't empty.
 *
 *   SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run seed:demo -w @poddn/worker
 *
 * Idempotent: users are created with fixed ids (skipped if present), audio is upserted
 * to audio/blurbs/{id}.m4a, blurb rows are upserted. Run `npm run demo:audio` first if
 * apps/web/public/demo/*.m4a doesn't exist yet. Demo accounts use @example.invalid
 * emails and can't sign in.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { kindForDuration, qualityScore, tierFor } from '@poddn/core';
import { buildDemoBlurbs, DEMO_BLURB_SEEDS, DEMO_PROFILE_SEEDS, demoAudioKey } from '@poddn/core/demo';
import { repoRoot } from './paths';

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}
const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
const ROOT = repoRoot();

async function ensureUsers() {
  for (const p of DEMO_PROFILE_SEEDS) {
    const { data: existing } = await db.auth.admin.getUserById(p.id);
    if (!existing?.user) {
      const { error } = await db.auth.admin.createUser({
        id: p.id,
        email: `demo+${p.handle.replace(/[^a-z0-9]/gi, '')}@example.invalid`,
        email_confirm: true,
        user_metadata: { handle: p.handle, display_name: p.display_name, demo: true },
      });
      if (error) throw new Error(`create ${p.handle}: ${error.message}`);
    }
    // The signup trigger made the profile; fill in the rest.
    const { error } = await db.from('profiles').update({
      handle: p.handle,
      display_name: p.display_name,
      bio: p.bio,
      is_verified: !!p.is_verified,
      topics: p.topics,
      follower_count: p.follower_count,
      following_count: p.following_count,
      onboarded_at: new Date().toISOString(),
    }).eq('id', p.id);
    if (error) throw new Error(`profile ${p.handle}: ${error.message}`);
    console.log(`✓ @${p.handle}`);
  }
}

async function uploadAudio(id: string): Promise<string> {
  const file = await readFile(join(ROOT, 'apps/web/public', demoAudioKey(id)));
  const path = `blurbs/${id}.m4a`;
  const { error } = await db.storage.from('audio').upload(path, file, { contentType: 'audio/mp4', upsert: true, cacheControl: '31536000' });
  if (error) throw new Error(`upload ${path}: ${error.message}`);
  return path;
}

async function seedBlurbs() {
  const now = new Date();
  const cards = new Map(buildDemoBlurbs(now).map((c) => [c.id, c]));
  const handleToId = new Map(DEMO_PROFILE_SEEDS.map((p) => [p.handle, p.id]));
  // Parents first so replies can reference them.
  const ordered = [...DEMO_BLURB_SEEDS].sort((a, b) => Number(!!a.parent) - Number(!!b.parent));
  for (const s of ordered) {
    const card = cards.get(s.id)!;
    const path = await uploadAudio(s.id);
    const audioUrl = db.storage.from('audio').getPublicUrl(path).data.publicUrl;
    const stats = {
      listens: s.stats.listens,
      completions: Math.round(s.stats.listens * 0.72),
      replays: Math.round(s.stats.listens * 0.05),
      likes: s.stats.likes,
      saves: s.stats.saves,
      shares: s.stats.shares,
      voiceReplies: s.stats.replies,
      followsFrom: Math.round(s.stats.likes * 0.04),
    };
    const quality = qualityScore(stats);
    const publishedAt = new Date(now.getTime() - s.minutes_ago * 60_000).toISOString();
    const { error } = await db.from('blurbs').upsert({
      id: s.id,
      author_id: handleToId.get(s.author)!,
      parent_id: s.parent ?? null,
      root_id: s.parent ?? null,
      is_duet: !!s.is_duet,
      kind: kindForDuration(card.duration_ms),
      status: 'ready',
      visibility: 'public',
      is_anonymous: !!s.is_anonymous,
      audio_path: path,
      audio_url: audioUrl,
      duration_ms: card.duration_ms,
      waveform: card.waveform,
      title: s.title,
      transcript: s.script,
      transcript_segments: card.transcript_segments,
      topic: s.topic,
      language: 'en',
      listen_count: stats.listens,
      completion_count: stats.completions,
      replay_count: stats.replays,
      like_count: s.stats.likes,
      save_count: s.stats.saves,
      share_count: s.stats.shares,
      reply_count: s.stats.replies,
      comment_count: s.stats.comments,
      follow_from_count: stats.followsFrom,
      quality,
      score: quality,
      tier: tierFor(stats.listens, quality),
      published_at: publishedAt,
      created_at: publishedAt,
    });
    if (error) throw new Error(`blurb ${s.id}: ${error.message}`);
    console.log(`✓ ${demoAudioKey(s.id)} ${s.title}`);
  }
  // Keep profile blurb counts honest (anonymous posts don't count).
  for (const p of DEMO_PROFILE_SEEDS) {
    const count = DEMO_BLURB_SEEDS.filter((b) => b.author === p.handle && !b.is_anonymous).length;
    await db.from('profiles').update({ blurb_count: count }).eq('id', p.id);
  }
  const { data, error } = await db.rpc('refresh_blurb_scores');
  if (error) throw new Error(`refresh_blurb_scores: ${error.message}`);
  console.log(`✓ refreshed ${data} scores`);
}

async function seedFollows() {
  // A small graph so Following isn't empty for the demo voices.
  const pairs: [string, string][] = [
    ['maya.talks', 'junpark'], ['junpark', 'maya.talks'], ['sofi.r', 'priya.k'], ['dre_builds', 'maya.talks'],
    ['tashatells', 'sofi.r'], ['leo.courtside', 'tashatells'], ['priya.k', 'sofi.r'],
  ];
  const id = (h: string) => DEMO_PROFILE_SEEDS.find((p) => p.handle === h)!.id;
  const rows = pairs.map(([a, b]) => ({ follower_id: id(a), followee_id: id(b) }));
  const { error } = await db.from('follows').upsert(rows, { onConflict: 'follower_id,followee_id', ignoreDuplicates: true });
  if (error) throw new Error(`follows: ${error.message}`);
  // follow triggers bumped counters; restore the seeded display numbers.
  for (const p of DEMO_PROFILE_SEEDS) {
    await db.from('profiles').update({ follower_count: p.follower_count, following_count: p.following_count }).eq('id', p.id);
  }
  console.log(`✓ ${rows.length} follows`);
}

async function main() {
  await ensureUsers();
  await seedBlurbs();
  await seedFollows();
  console.log('\nDemo data seeded.');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

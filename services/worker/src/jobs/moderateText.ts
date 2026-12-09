/**
 * Screening for comments and profiles (queued by DB triggers on every new comment and every
 * username / display-name / bio / photo / link change). Comments are visible immediately and hidden if they fail; without a
 * moderation provider they stay up (reports are the backstop) — unlike audio, which fails closed.
 */
import { SAFETY_EMAIL } from '@poddn/core';
import { type Budget, PRICES, unlimitedBudget } from '../ai/budget';
import type { Moderator } from '../ai/moderate';
import { type Logger, silentLogger } from '../log';
import type { BlurbStore, JobRow } from '../supabase';

export interface ModerateTextDeps {
  store: BlurbStore;
  moderator: Moderator | null;
  budget?: Budget;
  log?: Logger;
}

export type TextOutcome = 'clean' | 'hidden' | 'cleared' | 'skipped';

const appeal = ` If you think this is a mistake, email ${SAFETY_EMAIL}.`;

async function screen(deps: ModerateTextDeps, text: string) {
  const budget = deps.budget ?? unlimitedBudget;
  if (!deps.moderator || !text.trim() || !(await budget.allow())) return null;
  const result = await deps.moderator.moderate(text); // errors → job retry
  await budget.record('openai', 'moderation', 1, PRICES.moderationPerCall);
  return result;
}

async function screenImage(deps: ModerateTextDeps, url: string) {
  const budget = deps.budget ?? unlimitedBudget;
  if (!deps.moderator?.moderateImage || !(await budget.allow())) return null;
  const result = await deps.moderator.moderateImage(url); // errors → job retry
  await budget.record('openai', 'moderation', 1, PRICES.moderationPerCall);
  return result;
}

/** "…/storage/v1/object/public/avatars/<uid>/<file>" → "<uid>/<file>" */
export function avatarPath(url: string): string | null {
  const m = /\/storage\/v1\/object\/public\/avatars\/([^?#]+)$/.exec(url);
  return m ? decodeURIComponent(m[1]!) : null;
}

/** A username as words for screening: "kill_all.x" → "kill all x". */
export const handleText = (handle: string) => handle.replace(/[._]+/g, ' ').trim();

/**
 * Profile links as words for screening: "https://www.instagram.com/kill.all_x" → "instagram com
 * kill all x". This catches abusive words in an address; it can't tell where a link leads
 * (reports and moderators cover that; the database already limits links to plain https ones).
 */
export function linksText(links: { website: string | null; socials: Record<string, unknown> | null } | null): string {
  const urls = [links?.website, ...Object.values(links?.socials ?? {})].filter((u): u is string => typeof u === 'string');
  return urls.map((u) => u.replace(/^https?:\/\/(www\.)?/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()).filter(Boolean).join('\n');
}

export async function moderateCommentJob(job: JobRow, deps: ModerateTextDeps): Promise<TextOutcome> {
  const log = (deps.log ?? silentLogger).child({ job: job.id });
  const id = String(job.payload.comment_id ?? '');
  if (!id) return 'skipped';
  const comment = await deps.store.getComment(id);
  if (!comment || comment.hidden_at) return 'skipped';
  const result = await screen(deps, comment.body);
  if (!result) return 'skipped';
  if (!result.flagged) return 'clean';
  // Comments are short and cheap to hide: any flag hides it; a moderator can restore it.
  await deps.store.hideComment(id, `moderation: ${result.categories.join(', ')}`);
  await deps.store.rpc('log_moderation_event', {
    p_target_type: 'comment',
    p_target_id: id,
    p_action: 'auto_remove',
    p_reason: result.categories.join(', ') || 'moderation',
    p_details: result,
    p_message: `Your comment was hidden because it appears to break the community guidelines.${appeal}`,
  });
  log.info('comment hidden by moderation', { comment: id, categories: result.categories });
  return 'hidden';
}

export async function moderateProfileJob(job: JobRow, deps: ModerateTextDeps): Promise<TextOutcome> {
  const log = (deps.log ?? silentLogger).child({ job: job.id });
  const id = String(job.payload.profile_id ?? '');
  if (!id) return 'skipped';
  const profile = await deps.store.getProfile(id);
  if (!profile) return 'skipped';
  // Screen fields separately so only the offending one is cleared. The username is the name
  // shown everywhere (display_name mirrors it), so it's always screened, with its separators read
  // as spaces ("kill_all.x" → "kill all x").
  const handleResult = profile.handle ? await screen(deps, handleText(profile.handle)) : null;
  const nameResult = profile.display_name && profile.display_name !== profile.handle ? await screen(deps, profile.display_name) : null;
  const bioResult = profile.bio ? await screen(deps, profile.bio) : null;
  // Website and socials: only when this job was queued by a link change (payload.links), so a
  // database from before the links columns is never asked for them. A flag removes them all.
  const links = job.payload.links === true ? linksText(await deps.store.getProfileLinks(id)) : '';
  const linksResult = links ? await screen(deps, links) : null;
  // Profile photos: any flag (sexual, violence, self-harm) removes the photo. A parenting app
  // shows these next to every pod, so there's no "keep for review" middle ground.
  const photoResult = profile.avatar_url ? await screenImage(deps, profile.avatar_url) : null;
  const patch: Record<string, unknown> = {};
  if (nameResult?.flagged && !handleResult?.flagged) patch.display_name = profile.handle;
  if (bioResult?.flagged) patch.bio = null;
  if (linksResult?.flagged) {
    patch.website = null;
    patch.socials = {};
  }
  if (photoResult?.flagged) patch.avatar_url = null;
  // A flagged username is replaced (if it's still the current one) with a neutral generated one.
  const newHandle = handleResult?.flagged
    ? await deps.store.rpc<string | null>('clear_flagged_handle', { p_profile_id: id, p_handle: profile.handle })
    : null;
  const fields = [...(newHandle ? ['handle'] : []), ...Object.keys(patch)];
  if (!fields.length) return handleResult || nameResult || bioResult || photoResult || linksResult ? 'clean' : 'skipped';
  if (Object.keys(patch).length) await deps.store.updateProfile(id, patch);
  if (photoResult?.flagged) {
    const path = avatarPath(profile.avatar_url!);
    // The photo is already off the profile; a failed delete only leaves an unlinked file.
    if (path) await deps.store.remove('avatars', [path]).catch((e: unknown) => log.warn('could not delete flagged photo', { error: String(e) }));
  }
  const categories = [...new Set([...(newHandle ? handleResult?.categories ?? [] : []), ...(nameResult?.categories ?? []),
    ...(bioResult?.categories ?? []), ...(photoResult?.categories ?? []), ...(linksResult?.categories ?? [])])];
  await deps.store.rpc('log_moderation_event', {
    p_target_type: 'profile',
    p_target_id: id,
    p_action: 'auto_remove',
    p_reason: categories.join(', ') || 'moderation',
    p_details: { fields, handle: newHandle ? handleResult : null, old_handle: newHandle ? profile.handle : undefined, name: nameResult, bio: bioResult, photo: photoResult, links: linksResult ?? undefined },
    p_message: newHandle
      ? `Your username was changed to @${newHandle} because it appears to break the community guidelines. You can pick a new one in your profile.${appeal}`
      : `Part of your profile was removed because it appears to break the community guidelines.${appeal}`,
  });
  log.info('profile text cleared by moderation', { profile: id, fields });
  return 'cleared';
}

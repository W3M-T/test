/**
 * Public surfaces never render held (awaiting review) or removed blurbs, or hidden comments.
 * The database already filters these for non-authors; this is defence in depth for every
 * read path on the web, the Device API and Alexa.
 */
import type { BlurbCard, Comment } from '@poddn/core';

export function isPublicBlurb(b: Pick<BlurbCard, 'status'>): boolean {
  return b.status !== 'held' && b.status !== 'removed' && b.status !== 'failed';
}

export const publicBlurbs = <T extends Pick<BlurbCard, 'status'>>(list: T[]): T[] => list.filter(isPublicBlurb);
export const visibleComments = <T extends Pick<Comment, 'hidden'>>(list: T[]): T[] => list.filter((c) => !c.hidden);

/** "Replying to @maya.talks" / "Replying to a removed blurb". */
export function parentLabel(parent: BlurbCard['parent'], isDuet: boolean): { prefix: string; handle: string | null } {
  if (!parent || parent.unavailable || !parent.author_handle) {
    return { prefix: isDuet ? 'Duet with a removed blurb' : 'Replying to a removed blurb', handle: null };
  }
  return { prefix: isDuet ? 'Duet with' : 'Replying to', handle: parent.author_handle };
}

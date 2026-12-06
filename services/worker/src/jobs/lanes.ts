import type { JobHandler } from './runner';

/**
 * Jobs that run in their own lane. A share video can wait; a new pod going live is what the
 * person who just posted is watching. With one shared queue, a burst of renders held new pods
 * back, so renders get their own slots and the pods lane never claims them.
 */
export const VIDEO_JOB_TYPES: ReadonlySet<string> = new Set(['render_video']);

export interface Lanes {
  /** Everything people wait on: new pods, moderation, deletions. */
  pods: Record<string, JobHandler>;
  /** Share video renders. */
  video: Record<string, JobHandler>;
}

export function splitLanes(handlers: Record<string, JobHandler>): Lanes {
  const lanes: Lanes = { pods: {}, video: {} };
  for (const [type, handler] of Object.entries(handlers)) {
    lanes[VIDEO_JOB_TYPES.has(type) ? 'video' : 'pods'][type] = handler;
  }
  return lanes;
}

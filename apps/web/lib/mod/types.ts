import type { ModLogEntry, ModQueueItem } from '@poddn/core';

/** One row of mod_held(): a blurb waiting for a human decision. */
export interface HeldItem {
  id: string;
  title: string | null;
  transcript: string | null;
  caption: string | null;
  topic: string | null;
  is_anonymous: boolean;
  duration_ms: number;
  created_at: string;
  /** Raw moderation provider output (or { error } when the provider was unavailable). */
  moderation: Record<string, unknown> | null;
  held_reason?: string | null;
  author: ModQueueItem['author'];
  /** Demo fixtures only: a playable public URL. */
  demo_audio_url?: string | null;
}

/** mod_user(): everything a moderator needs about one account. Keys beyond `profile` are optional. */
export interface ModUserDetail {
  profile: {
    id: string;
    handle: string;
    display_name: string;
    bio: string | null;
    /** "Find me elsewhere" links, as stored. */
    website?: string | null;
    socials?: Record<string, unknown> | null;
    avatar_url: string | null;
    created_at: string;
    follower_count?: number;
    blurb_count?: number;
  };
  role?: string;
  strikes?: number;
  suspended_until?: string | null;
  banned_at?: string | null;
  blurbs?: { id: string; title: string | null; status: string; is_anonymous: boolean; created_at: string }[];
  comments?: { id: string; body: string; hidden_at: string | null; created_at: string }[];
  reports?: { id: string; reason: string; target_type: string; status?: string; created_at: string }[];
  actions?: ModLogEntry[];
}

export type { ModLogEntry, ModQueueItem };

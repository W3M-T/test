/**
 * Wire types shared by every client. Field names are snake_case on purpose:
 * they are exactly what Postgres / PostgREST return, so there is no mapping layer
 * to drift out of sync with the schema in supabase/migrations.
 */
import type { BlurbKind } from './formats';
import type { ProfileSocials } from './links';

export type UUID = string;
export type ISODate = string;

/** 'held' = awaiting human review (moderation unsure or unavailable); never shown publicly. */
export type BlurbStatus = 'processing' | 'held' | 'ready' | 'failed' | 'removed';
export type Visibility = 'public' | 'followers';
export type FeedMode = 'for_you' | 'following' | 'trending' | 'topic';
export type ListenSource = 'feed' | 'profile' | 'thread' | 'search' | 'share' | 'alexa' | 'glasses' | 'web' | 'vr';
export type DeviceKind = 'alexa' | 'glasses' | 'vr' | 'web' | 'other';
export type NotificationType = 'follow' | 'like' | 'reply' | 'duet' | 'comment' | 'mention' | 'moderation';

/** One spoken word with its own timing (ms from the start of the processed audio). */
export interface TranscriptWord {
  start: number;
  end: number;
  text: string;
}

export interface TranscriptSegment {
  /** ms from start of the processed audio */
  start: number;
  end: number;
  text: string;
  /**
   * Word-level timing from the recognizer, when it gave any. Optional: older pods and text-only
   * models have none, and `segmentWords` (captions.ts) estimates them inside the segment instead.
   */
  words?: TranscriptWord[];
}

export interface AuthorSummary {
  id: UUID | null; // null when the blurb is anonymous and the viewer isn't the author
  handle: string;
  display_name: string;
  avatar_url: string | null;
  is_verified: boolean;
}

export interface ViewerState {
  liked: boolean;
  saved: boolean;
  following: boolean;
  is_author: boolean;
}

export interface ParentSummary {
  id: UUID;
  /** null (with unavailable: true) when the parent was removed or isn't visible to the viewer */
  title: string | null;
  author_handle: string | null;
  unavailable?: boolean;
}

/** A blurb as rendered in any feed / list. Returned by get_feed, get_blurb, etc. */
export interface BlurbCard {
  id: UUID;
  kind: BlurbKind;
  status: BlurbStatus;
  duration_ms: number;
  audio_url: string | null;
  waveform: number[];
  title: string | null;
  caption: string | null;
  transcript: string | null;
  transcript_segments: TranscriptSegment[];
  /** Main category: venting | tips | wins (see TOPICS). */
  topic: string | null;
  /** Up to 5 tags (see TAGS). */
  tags?: string[];
  is_anonymous: boolean;
  is_duet: boolean;
  parent_id: UUID | null;
  root_id: UUID | null;
  created_at: ISODate;
  listen_count: number;
  like_count: number;
  reply_count: number;
  comment_count: number;
  share_count: number;
  save_count: number;
  author: AuthorSummary;
  parent: ParentSummary | null;
  viewer: ViewerState;
}

export interface Profile {
  id: UUID;
  handle: string;
  display_name: string;
  bio: string | null;
  /** "Find me elsewhere" (see links.ts): a canonical https URL, and place → canonical https URL. */
  website?: string | null;
  socials?: ProfileSocials | null;
  avatar_url: string | null;
  is_verified: boolean;
  follower_count: number;
  following_count: number;
  blurb_count: number;
  /** Interests picked at signup: tag slugs (see TAGS). */
  topics: string[];
  created_at: ISODate;
  /** Present when fetched via get_profile with a signed-in viewer. */
  viewer_follows?: boolean;
  viewer_is_self?: boolean;
}

export interface UserSettings {
  narrator: boolean;
  earcons: boolean;
  autoplay: boolean;
  playback_rate: number;
  hands_free_voice: boolean;
  prefer_bluetooth_mic: boolean;
}

export const DEFAULT_SETTINGS: UserSettings = {
  narrator: false,
  earcons: true,
  autoplay: true,
  playback_rate: 1,
  hands_free_voice: true,
  prefer_bluetooth_mic: true,
};

export interface Comment {
  id: UUID;
  blurb_id: UUID;
  body: string;
  /** Only ever true for your own comments (others' hidden comments aren't returned). */
  hidden?: boolean;
  source: 'app' | 'alexa' | 'web';
  created_at: ISODate;
  author: AuthorSummary;
}

export interface AppNotification {
  id: UUID;
  type: NotificationType;
  /** For 'moderation': what happened, e.g. "Your blurb was removed for harassment." */
  message?: string | null;
  created_at: ISODate;
  read_at: ISODate | null;
  actor: AuthorSummary | null;
  blurb: { id: UUID; title: string | null } | null;
}

export interface FeedRequest {
  mode: FeedMode;
  /** Category filter (venting | tips | wins). */
  topic?: string | null;
  /** Tag filter (e.g. "toddlers"). */
  tag?: string | null;
  limit?: number;
  /** For ranked feeds: ids the client already has, so the server won't repeat them. */
  exclude?: UUID[];
  /** For chronological feeds: only items older than this. */
  before?: ISODate | null;
}

/**
 * A pod read with the sound off (captions only). Never a listen: it's stored on its own
 * (record_read) and doesn't feed ranking.
 */
export interface ReadEvent {
  blurb_id: UUID;
  read_ms: number;
  completed: boolean;
  source: ListenSource;
}

export interface ListenEvent {
  blurb_id: UUID;
  listened_ms: number;
  completed: boolean;
  replay: boolean;
  source: ListenSource;
}

export interface CreateBlurbInput {
  id: UUID;
  raw_path: string;
  duration_ms: number;
  caption?: string | null;
  topic?: string | null;
  tags?: string[];
  is_anonymous?: boolean;
  parent_id?: UUID | null;
  is_duet?: boolean;
  visibility?: Visibility;
}

export interface SearchResults {
  blurbs: BlurbCard[];
  profiles: Profile[];
  topics: { slug: string; name: string }[];
}

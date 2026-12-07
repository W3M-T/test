/**
 * Contract for the Poddn Device API (served by apps/web on Vercel at /api/v1).
 * Thin clients — smart glasses companions, the VR listener, the Alexa skill, and any
 * future integration — talk to this instead of to Supabase directly.
 *
 * Auth: `Authorization: Bearer <device token>` (issued by the pairing flow).
 * Reads work without a token; writes require one.
 */
import type { GlanceCard } from './glance';
import type { BlurbCard, DeviceKind, FeedMode, ListenSource, Profile } from './types';
import type { VoiceCommand, VoiceContext } from './voice';

export const DEVICE_API_PREFIX = '/api/v1';

export interface DeviceBlurb extends BlurbCard {
  glance: GlanceCard;
  narrator_intro: string;
  share_url: string;
}

export interface FeedResponse {
  items: DeviceBlurb[];
  mode: FeedMode;
  topic: string | null;
}

export interface PairStartRequest {
  device_kind: DeviceKind;
  device_label: string;
}

export interface PairStartResponse {
  link_id: string;
  code: string;
  /** Secret the device uses to poll; never shown to the user. */
  poll_secret: string;
  expires_at: string;
  /** What a speaker / narrator should say. */
  speech: string;
  /** Where the user enters the code if they don't have the app. */
  link_url: string;
}

export interface PairPollRequest {
  link_id: string;
  poll_secret: string;
}

export type PairPollResponse =
  | { status: 'pending' | 'expired' }
  | { status: 'linked'; token: string; user: Pick<Profile, 'id' | 'handle' | 'display_name' | 'avatar_url'> };

export interface CommandRequest {
  text: string;
  blurb_id?: string | null;
  context?: VoiceContext;
}

export interface CommandResponse {
  command: VoiceCommand | null;
  /** Sentence for the device to speak (or show), already confirmed server-side. */
  speech: string;
  /** For navigation commands the device performs the action itself. */
  client_action: 'next' | 'previous' | 'pause' | 'play' | 'replay' | 'record' | 'reply' | 'speed' | 'feed' | 'topic' | null;
  ok: boolean;
}

export interface ListenRequest {
  listened_ms: number;
  completed: boolean;
  replay?: boolean;
  source?: ListenSource;
}

export interface ApiError {
  error: string;
  code: 'unauthorized' | 'forbidden' | 'not_found' | 'bad_request' | 'rate_limited' | 'server_error';
}

export const DEVICE_API_ROUTES = {
  feed: `${DEVICE_API_PREFIX}/feed`,
  blurb: (id: string) => `${DEVICE_API_PREFIX}/blurbs/${id}`,
  like: (id: string) => `${DEVICE_API_PREFIX}/blurbs/${id}/like`,
  save: (id: string) => `${DEVICE_API_PREFIX}/blurbs/${id}/save`,
  listen: (id: string) => `${DEVICE_API_PREFIX}/blurbs/${id}/listen`,
  comments: (id: string) => `${DEVICE_API_PREFIX}/blurbs/${id}/comments`,
  follow: (profileId: string) => `${DEVICE_API_PREFIX}/profiles/${profileId}/follow`,
  command: `${DEVICE_API_PREFIX}/command`,
  me: `${DEVICE_API_PREFIX}/me`,
  pairStart: `${DEVICE_API_PREFIX}/devices/pair/start`,
  pairPoll: `${DEVICE_API_PREFIX}/devices/pair/poll`,
} as const;

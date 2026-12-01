import type {
  AppNotification, BlurbCard, Comment, DeviceKind, FeedRequest, HandleCheck, ListenEvent, Profile, SearchResults,
} from '@poddn/core';

export type ProfileTab = 'blurbs' | 'replies' | 'saved';

export interface PublishInput {
  /** Local file URI (native) or blob URL (web) of the recording. */
  localUri: string;
  durationMs: number;
  caption?: string | null;
  topic?: string | null;
  isAnonymous?: boolean;
  parentId?: string | null;
  isDuet?: boolean;
  /** Meter levels captured while recording — used as the waveform until the server's is ready. */
  levels: number[];
}

export interface LinkedDevice {
  id: string;
  device_kind: DeviceKind;
  device_label: string;
  created_at: string;
  last_used_at: string | null;
}

export type ProfilePatch = Partial<Pick<Profile, 'handle' | 'display_name' | 'bio' | 'topics' | 'avatar_url'>> & { onboarded?: boolean };

export type ReportReason = 'spam' | 'harassment' | 'hate' | 'violence' | 'sexual' | 'self_harm' | 'misinformation' | 'other';

export interface PoddnApi {
  readonly mode: 'demo' | 'live';

  // Auth
  currentProfile(): Promise<Profile | null>;
  onAuthChange(cb: (profile: Profile | null) => void): () => void;
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<Profile>;
  signOut(): Promise<void>;
  updateProfile(patch: ProfilePatch): Promise<Profile>;
  isOnboarded(): Promise<boolean>;
  /** Live username availability (format, reserved, taken, recently released) + suggestions. */
  checkHandle(handle: string): Promise<HandleCheck>;
  /** Upload a square avatar image; returns its public URL (not yet saved to the profile). */
  uploadAvatar(localUri: string): Promise<string>;

  // Reads
  getFeed(req: FeedRequest): Promise<BlurbCard[]>;
  getBlurb(id: string): Promise<BlurbCard | null>;
  getReplies(id: string): Promise<BlurbCard[]>;
  getProfile(handleOrId: string): Promise<Profile | null>;
  getProfileBlurbs(profileId: string, tab: ProfileTab): Promise<BlurbCard[]>;
  search(query: string): Promise<SearchResults>;
  getComments(blurbId: string): Promise<Comment[]>;
  getNotifications(): Promise<AppNotification[]>;
  markNotificationsRead(): Promise<void>;

  // Writes
  setLike(blurbId: string, on: boolean): Promise<void>;
  setSave(blurbId: string, on: boolean): Promise<void>;
  setFollow(profileId: string, on: boolean, sourceBlurbId?: string | null): Promise<void>;
  addComment(blurbId: string, body: string): Promise<Comment>;
  recordListen(ev: ListenEvent): Promise<void>;
  recordShare(blurbId: string, channel: string): Promise<void>;
  publish(input: PublishInput): Promise<BlurbCard>;
  deleteBlurb(id: string): Promise<void>;
  report(blurbId: string, reason: ReportReason): Promise<void>;
  block(profileId: string): Promise<void>;

  // Devices
  claimDeviceCode(code: string): Promise<{ ok: boolean; error?: string; device_label?: string; device_kind?: DeviceKind }>;
  listDevices(): Promise<LinkedDevice[]>;
  revokeDevice(id: string): Promise<void>;

  // Realtime + push
  watchBlurb(id: string, cb: (status: BlurbCard['status']) => void): () => void;
  registerPushToken(token: string, platform: string): Promise<void>;
}

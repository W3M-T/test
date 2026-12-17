import type {
  AnonStatus,
  AnalyticsEvent, AppNotification, BlockedEntry, BlurbCard, Comment, DeviceKind, FeedRequest, HandleCheck, ListenEvent, ReadEvent,
  OnboardingInput, Profile, PushCategory, ReportReason, ReportResult, ReportTarget, SearchResults,
} from '@poddn/core';

export type { ReportReason } from '@poddn/core';

export type ProfileTab = 'blurbs' | 'replies' | 'saved';

export interface ServerSettings {
  push: Record<PushCategory, boolean>;
  /** Email digests of activity you haven't seen. */
  email: Record<PushCategory, boolean>;
  [key: string]: unknown;
}

export interface PublishInput {
  /** Stable id for this recording: retries reuse it, so a flaky network never double-posts. */
  id: string;
  /** Local file URI (native) or blob URL (web) of the recording. */
  localUri: string;
  durationMs: number;
  caption?: string | null;
  topic?: string | null;
  isAnonymous?: boolean;
  /** Up to MAX_TAGS tag slugs (none: Poddn picks). */
  tags?: string[];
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

export type ProfilePatch = Partial<Pick<Profile, 'handle' | 'display_name' | 'bio' | 'topics' | 'avatar_url' | 'website' | 'socials'>> & { onboarded?: boolean };


export interface PoddnApi {
  readonly mode: 'demo' | 'live';

  // Auth
  currentProfile(): Promise<Profile | null>;
  onAuthChange(cb: (profile: Profile | null) => void): () => void;
  sendCode(email: string): Promise<void>;
  verifyCode(email: string, code: string): Promise<Profile>;
  /** Accounts that have a password (made on the website, or App Review's account). */
  signInWithPassword(email: string, password: string): Promise<Profile>;
  /** Sign in with Apple / Google: an ID token from the native SDK, verified by Supabase. */
  signInWithIdToken(cred: { provider: 'apple' | 'google'; token: string; nonce?: string }): Promise<Profile>;
  signOut(): Promise<void>;
  /** How the signed-in account can sign in ('email', 'apple', 'google'). */
  signInProviders(): Promise<string[]>;
  updateProfile(patch: ProfilePatch): Promise<Profile>;
  isOnboarded(): Promise<boolean>;
  /** Live username availability (format, reserved, taken, recently released) + suggestions. */
  checkHandle(handle: string): Promise<HandleCheck>;
  /** Upload a square avatar image; returns its public URL (not yet saved to the profile). */
  uploadAvatar(localUri: string): Promise<string>;
  /** Finish onboarding: username, name, interests and the age gate (sets onboarded server-side). */
  completeOnboarding(input: OnboardingInput): Promise<Profile>;
  deleteAccount(): Promise<void>;
  exportData(): Promise<unknown>;
  getSettings(): Promise<ServerSettings>;
  updateSettings(patch: Partial<ServerSettings>): Promise<ServerSettings>;
  /** A test notification to every device you get them on (this phone, browsers). At most one a minute. */
  sendTestPush(): Promise<{ app_devices: number; browsers: number }>;
  /** Whether you're on the WWTB team (the same check WWTB uses), for the dashboard link. */
  isWwtbMember(): Promise<boolean>;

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
  /** Read with the sound off: kept apart from listens, and never counted as one. */
  recordRead(ev: ReadEvent): Promise<void>;
  recordShare(blurbId: string, channel: string): Promise<void>;
  /** The pod's captioned share video, or 'rendering' (poll again) / 'unavailable'. */
  podVideo(blurbId: string): Promise<PodVideo>;
  publish(input: PublishInput): Promise<BlurbCard>;
  /** Whether this account may post anonymously right now (null if the check failed). */
  getAnonymousStatus(): Promise<AnonStatus | null>;
  deleteBlurb(id: string): Promise<void>;
  report(target: ReportTarget, targetId: string, reason: ReportReason, details?: string | null): Promise<ReportResult>;
  blockUser(profileId: string): Promise<void>;
  /** Block whoever posted an anonymous blurb, without learning who they are. */
  blockAnonymousAuthor(blurbId: string): Promise<void>;
  getBlocked(): Promise<BlockedEntry[]>;
  unblock(kind: BlockedEntry['kind'], id: string): Promise<void>;
  deleteComment(commentId: string): Promise<void>;
  track(event: AnalyticsEvent, props?: Record<string, unknown>): Promise<void>;

  // Devices
  claimDeviceCode(code: string): Promise<{ ok: boolean; error?: string; device_label?: string; device_kind?: DeviceKind }>;
  listDevices(): Promise<LinkedDevice[]>;
  revokeDevice(id: string): Promise<void>;

  // Realtime + push
  watchBlurb(id: string, cb: (status: BlurbCard['status']) => void): () => void;
  registerPushToken(token: string, platform: string): Promise<void>;
  unregisterPushToken(token: string): Promise<void>;
}

export type PodVideo = { status: 'ready'; url: string } | { status: 'rendering' } | { status: 'unavailable' };

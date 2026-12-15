/** Shapes returned by the public.wwtb_* functions (supabase/migrations/20261207000001_wwtb.sql). */
export type WeekStatus = 'open' | 'locked' | 'archived';

export interface Week {
  id: number;
  show_date: string;
  tz: string;
  opens_at: string;
  locks_at: string;
  show_at: string;
  rollover_at: string;
  closed_at: string | null;
  status: WeekStatus;
}

export interface Topic {
  id: number;
  week_id: number;
  member_id: number;
  member_name: string;
  member_hue: number | null;
  title: string;
  /** The heading was made from the context or link (nobody typed one); the AI headline replaces it. */
  title_auto?: boolean;
  description: string;
  link: string | null;
  summary: string | null;
  summary_status: 'pending' | 'ready' | 'failed';
  summary_note: 'description_only' | 'limit' | null;
  summary_runs: number;
  summary_requested_at: string | null;
  created_at: string;
  edited_at: string | null;
  position: number | null;
  /** Thumbs-ups, and who gave them (roster ids). */
  votes?: number;
  voter_ids?: number[];
}

export interface Me {
  allowed: boolean;
  is_admin?: boolean;
  member_id?: number | null;
  name?: string;
  hue?: number | null;
}

export interface Board {
  now: string;
  me: { member_id: number | null; name: string; hue: number | null; is_admin: boolean };
  week: Week;
  topics: Topic[];
  members: { id: number; name: string; hue: number | null }[];
}

export interface PastWeekRow {
  show_date: string;
  show_at: string;
  closed_at: string | null;
  topic_count: number;
  pick_count: number;
}

export interface PastWeek {
  now: string;
  week: Week;
  topics: Topic[];
}

export interface RosterRow {
  id: number;
  name: string;
  note: string | null;
  hue: number | null;
  active: boolean;
  linked: boolean;
  linked_at: string | null;
  email: string | null;
  handle: string | null;
  is_admin: boolean;
  is_me: boolean;
  /** A team code was made and hasn't been used yet. */
  code_pending?: boolean;
  code_created_at?: string | null;
}

export interface EventRow {
  id: number;
  at: string;
  who: string;
  kind: string;
  detail: string;
}

/** Team chat (supabase/migrations/20261209000001_wwtb_chat.sql). */
export interface ChatImage {
  path: string;
  w: number;
  h: number;
}

export interface ChatReaction {
  emoji: string;
  member_ids: number[];
}

export interface ChatMessage {
  id: number;
  kind: 'text' | 'system' | 'ai';
  member_id: number | null;
  member_name: string | null;
  member_hue: number | null;
  body: string;
  images: ChatImage[];
  reply: { id: number; member_name: string; body: string; images: number; deleted: boolean } | null;
  topic: { id: number; title: string; week_id: number } | null;
  link: { url: string; title: string | null; description: string | null; site: string | null; image?: string | null; status: 'pending' | 'ready' | 'failed' | null } | null;
  ai: { status: 'pending' | 'ready' | 'failed' | null; count: number | null; requested_by: string | null } | null;
  reactions: ChatReaction[];
  created_at: string;
  edited_at: string | null;
  deleted: boolean;
  /** Deleted by someone other than the author (the admin). */
  deleted_by_admin?: boolean;
}

export interface ChatRead {
  member_id: number;
  last_read_id: number;
}

export interface ChatPage {
  now: string;
  me: { member_id: number | null; name: string; is_admin: boolean };
  members: { id: number; name: string; hue: number | null }[];
  messages: ChatMessage[];
  has_more: boolean;
  last_read_id: number;
  reads: ChatRead[];
}

export interface ChatUpdates {
  now: string;
  messages: ChatMessage[];
  /** Messages the caller hid ("Delete for me") lately, maybe on another device. */
  hidden?: number[];
  reads: ChatRead[];
}

/** WWTB Settings: notifications (supabase/migrations/20261210000001_wwtb_delete_notify.sql). */
export interface NotifyPrefs {
  push_chat: 'all' | 'replies' | 'off';
  push_board: boolean;
  email_chat: boolean;
  email_board: boolean;
  /** Notifications on the phone, through the Poddn app (on by default). */
  push_app: boolean;
}

export interface PushDevice {
  id: number;
  label: string;
  endpoint: string;
  created_at: string;
  last_ok_at: string | null;
}

export type NotifySettings =
  | { member: false }
  | { member: true; email: string | null; prefs: NotifyPrefs; devices: PushDevice[]; app_devices?: number };

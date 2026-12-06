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

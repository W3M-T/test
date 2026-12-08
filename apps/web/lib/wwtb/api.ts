/**
 * WWTB data access: thin wrappers over the public.wwtb_* RPCs, called as the signed-in person.
 * The database decides who may do what (roster membership, the admin role, the cutoff, the five
 * picks); this file only shapes calls. Errors carry the database's own message.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Board, ChatImage, ChatMessage, ChatPage, ChatUpdates, EventRow, Me, NotifyPrefs, NotifySettings, PastWeek, PastWeekRow, RosterRow, Week } from './types';

export interface WwtbApi {
  me(): Promise<Me>;
  board(): Promise<Board>;
  pastWeeks(): Promise<PastWeekRow[]>;
  pastWeek(showDate: string): Promise<PastWeek | null>;
  addTopic(weekId: number, title: string, description: string, link: string): Promise<number>;
  editTopic(topicId: number, title: string, description: string, link: string): Promise<number>;
  withdrawTopic(topicId: number): Promise<void>;
  /** Thumbs-up on or off; returns the topic's count. */
  vote(topicId: number, on: boolean): Promise<number>;
  retrySummary(topicId: number): Promise<boolean>;
  select(weekId: number, topicId: number): Promise<number>;
  deselect(weekId: number, topicId: number): Promise<void>;
  move(weekId: number, topicId: number, direction: 'up' | 'down'): Promise<number>;
  roster(): Promise<RosterRow[]>;
  addMember(name: string, account: string): Promise<number>;
  updateMember(id: number, name: string, note: string, account: string): Promise<void>;
  setActive(id: number, active: boolean): Promise<void>;
  moveShow(weekId: number, showDate: string, time: string): Promise<Week>;
  reopen(weekId: number, untilIso: string): Promise<Week>;
  closeWeek(weekId: number): Promise<void>;
  removeTopic(topicId: number, reason: string): Promise<void>;
  events(limit: number, offset: number): Promise<{ total: number; rows: EventRow[] }>;
  /** Admin: a new one-time team code for an unlinked roster row. Shown once. */
  createCode(id: number): Promise<string>;
  /** Links the signed-in account to the roster row the code was made for. */
  redeemCode(code: string): Promise<{ ok: boolean; name?: string; error?: string }>;
  /** Team chat: a page of history (newest last), before a message id or the latest. */
  chat(before?: number | null, limit?: number): Promise<ChatPage>;
  /** Messages new or changed since the last look (`since` is the `now` the last answer gave). */
  chatUpdates(since: string): Promise<ChatUpdates>;
  chatUnread(): Promise<number>;
  chatSend(body: string, replyTo: number | null, topicId: number | null, images: ChatImage[]): Promise<ChatMessage>;
  chatEdit(messageId: number, body: string): Promise<ChatMessage>;
  /** "Delete for everyone": your own message (the admin: anyone's). Leaves a "deleted" line. */
  chatDelete(messageId: number): Promise<void>;
  /** "Delete for me": hides any message from your own view only. */
  chatHide(messageId: number): Promise<void>;
  /** Toggles an emoji; resolves true when it's now on. */
  chatReact(messageId: number, emoji: string): Promise<boolean>;
  /** Marks everything up to messageId read; resolves to the unread count left. */
  chatRead(messageId: number): Promise<number>;
  /** Asks for an AI catch-up summary; resolves to its (pending) message. */
  chatSummarize(): Promise<ChatMessage>;
  /** Settings: notification choices and the devices push is on for. */
  notifySettings(): Promise<NotifySettings>;
  notifyUpdate(prefs: Partial<NotifyPrefs>): Promise<NotifySettings>;
  pushSubscribe(endpoint: string, p256dh: string, auth: string, label: string): Promise<number>;
  pushUnsubscribe(by: { endpoint?: string; id?: number }): Promise<void>;
  /** Sends a test notification to every device you turned push on for; resolves to how many. */
  pushTest(): Promise<number>;
}

export class WwtbError extends Error {
  readonly code: string | null;
  constructor(message: string, code: string | null) {
    super(message);
    this.code = code;
  }
}

export function createWwtbApi(sb: SupabaseClient): WwtbApi {
  async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new WwtbError(error.message || 'Something went wrong. Try again.', error.code ?? null);
    return data as T;
  }
  return {
    me: async () => (await call<Me | null>('wwtb_me')) ?? { allowed: false },
    board: () => call<Board>('wwtb_board'),
    pastWeeks: async () => (await call<PastWeekRow[] | null>('wwtb_past_weeks')) ?? [],
    pastWeek: (showDate) => call<PastWeek | null>('wwtb_past_week', { p_show: showDate }),
    addTopic: (weekId, title, description, link) =>
      call<number>('wwtb_add_topic', { p_week: weekId, p_title: title, p_description: description, p_link: link }),
    editTopic: (topicId, title, description, link) =>
      call<number>('wwtb_edit_topic', { p_topic: topicId, p_title: title, p_description: description, p_link: link }),
    withdrawTopic: (topicId) => call<void>('wwtb_withdraw_topic', { p_topic: topicId }),
    vote: (topicId, on) => call<number>('wwtb_vote', { p_topic: topicId, p_on: on }),
    retrySummary: (topicId) => call<boolean>('wwtb_retry_summary', { p_topic: topicId }),
    select: (weekId, topicId) => call<number>('wwtb_select', { p_week: weekId, p_topic: topicId }),
    deselect: (weekId, topicId) => call<void>('wwtb_deselect', { p_week: weekId, p_topic: topicId }),
    move: (weekId, topicId, direction) => call<number>('wwtb_move', { p_week: weekId, p_topic: topicId, p_direction: direction }),
    roster: async () => (await call<RosterRow[] | null>('wwtb_admin_roster')) ?? [],
    addMember: (name, account) => call<number>('wwtb_admin_add_member', { p_name: name, p_account: account }),
    updateMember: (id, name, note, account) => call<void>('wwtb_admin_update_member', { p_id: id, p_name: name, p_note: note, p_account: account }),
    createCode: (id) => call<string>('wwtb_admin_create_code', { p_id: id }),
    redeemCode: async (code) => (await call<{ ok: boolean; name?: string; error?: string } | null>('wwtb_redeem_code', { p_code: code })) ?? { ok: false },
    setActive: (id, active) => call<void>('wwtb_admin_set_active', { p_id: id, p_active: active }),
    moveShow: (weekId, showDate, time) => call<Week>('wwtb_admin_move_show', { p_week: weekId, p_show: showDate, p_time: time }),
    reopen: (weekId, untilIso) => call<Week>('wwtb_admin_reopen', { p_week: weekId, p_until: untilIso }),
    closeWeek: (weekId) => call<void>('wwtb_admin_close_week', { p_week: weekId }),
    removeTopic: (topicId, reason) => call<void>('wwtb_admin_remove_topic', { p_topic: topicId, p_reason: reason }),
    chat: (before = null, limit = 50) => call<ChatPage>('wwtb_chat', { p_before: before, p_limit: limit }),
    chatUpdates: (since) => call<ChatUpdates>('wwtb_chat_updates', { p_since: since }),
    chatUnread: async () => (await call<number | null>('wwtb_chat_unread')) ?? 0,
    chatSend: (body, replyTo, topicId, images) =>
      call<ChatMessage>('wwtb_chat_send', { p_body: body, p_reply_to: replyTo, p_topic: topicId, p_images: images }),
    chatEdit: (messageId, body) => call<ChatMessage>('wwtb_chat_edit', { p_message: messageId, p_body: body }),
    chatDelete: (messageId) => call<void>('wwtb_chat_delete', { p_message: messageId }),
    chatReact: (messageId, emoji) => call<boolean>('wwtb_chat_react', { p_message: messageId, p_emoji: emoji }),
    chatRead: async (messageId) => (await call<number | null>('wwtb_chat_read', { p_message: messageId })) ?? 0,
    chatHide: (messageId) => call<void>('wwtb_chat_hide', { p_message: messageId }),
    chatSummarize: () => call<ChatMessage>('wwtb_chat_summarize'),
    notifySettings: async () => (await call<NotifySettings | null>('wwtb_notify_settings')) ?? { member: false },
    notifyUpdate: (prefs) => call<NotifySettings>('wwtb_notify_update', { p_prefs: prefs }),
    pushSubscribe: (endpoint, p256dh, auth, label) =>
      call<number>('wwtb_push_subscribe', { p_endpoint: endpoint, p_p256dh: p256dh, p_auth: auth, p_label: label }),
    pushUnsubscribe: ({ endpoint, id }) => call<void>('wwtb_push_unsubscribe', { p_endpoint: endpoint ?? null, p_id: id ?? null }),
    pushTest: () => call<number>('wwtb_push_test'),
    events: async (limit, offset) => (await call<{ total: number; rows: EventRow[] } | null>('wwtb_admin_events', { p_limit: limit, p_offset: offset })) ?? { total: 0, rows: [] },
  };
}

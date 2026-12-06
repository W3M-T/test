/** WWTB fixtures shaped exactly like the wwtb_* RPCs return them (unit tests and the screenshot check). */
import type { Board, EventRow, PastWeek, PastWeekRow, RosterRow, Topic, Week } from '../lib/wwtb/types';

export const TZ = 'America/Chicago';

const base = { summary_runs: 1, summary_requested_at: '2026-12-10T17:20:00Z', edited_at: null, week_id: 1 };
const T = (id: number, member_id: number, member_name: string, member_hue: number, title: string, description: string, created_at: string, extra: Partial<Topic> = {}): Topic => ({
  ...base, id, member_id, member_name, member_hue, title, description, created_at, link: null, summary: null,
  summary_status: 'ready', summary_note: null, position: null, ...extra,
});

export function topicsFixture(picked = false): Topic[] {
  const p = (n: number) => (picked ? { position: n } : {});
  return [
    T(7, 4, 'Darris', 158, 'A defense of the group project', 'Everyone hated them. But did they teach us something about working with people we did not pick?', '2026-12-11T22:31:00Z', { summary: 'Defends school group projects as practice for working with people you did not choose, despite how unpopular they were.', ...p(3) }),
    T(6, 3, 'Jayce', 262, 'Who actually reads the terms of service?', 'We click agree on everything. What have we signed away, and does it matter?', '2026-12-11T03:52:00Z', { summary: 'Asks what people accept when they agree to terms of service without reading them, and whether the habit has real costs.' }),
    T(5, 1, 'Jonathan', 330, 'Is the group chat replacing the dinner party?', 'Friends now plan, argue and gossip in group chats. Does anything real get lost when the table disappears?', '2026-12-10T20:05:00Z', { summary: 'Looks at how friend groups now plan and debate over group chats instead of in person, and what may be lost when the shared table goes away.' }),
    T(4, 1, 'Jonathan', 330, 'Newsletter fatigue', 'I keep subscribing and then never opening them. Is the newsletter format dying, or am I just bad at email?', '2026-12-10T17:20:00Z', picked ? { summary: 'Considers why people stop opening newsletters they signed up for, and whether the format can last.' } : { summary_status: 'pending', summary_requested_at: '2026-12-10T17:58:00Z' }),
    T(3, 2, 'Jason', 198, 'Why self-checkout lanes are disappearing', 'Some grocery chains are scaling back self-checkout. Shoppers and cashiers seem to disagree about whether it was ever a good idea.', '2026-12-10T02:05:00Z', { link: 'https://example.com/self-checkout', summary: 'Covers grocery chains cutting back self-checkout lanes and why shoppers and staff disagree about it. Details of specific stores are in the linked article.', ...p(1) }),
    T(2, 4, 'Darris', 158, 'The case for boring vacations', 'No itinerary, no landmarks. Just a chair and a week. Why does that feel like a confession?', '2026-12-09T21:42:00Z', { link: 'https://example.org/boring', summary: 'Argues that predictable, low-effort trips can be more restful than packed itineraries, and asks why people feel pressure to do more.', summary_note: 'description_only' }),
    T(1, 3, 'Jayce', 262, 'Do we still need to own movies?', 'Streaming libraries rotate constantly. At what point is a shelf of discs the sensible option again?', '2026-12-09T00:40:00Z', picked ? { link: 'https://example.com/movies', summary: 'Asks whether owning films still makes sense when streaming catalogs keep changing. Draws on the linked article for the ownership versus access argument.', ...p(2) } : { link: 'https://example.com/movies', summary_status: 'failed' }),
  ];
}

export function weekFixture(status: Week['status']): Week {
  return {
    id: 1, show_date: '2026-12-14', tz: TZ, opens_at: '2026-12-08T06:00:00Z', locks_at: '2026-12-12T06:00:00Z',
    show_at: '2026-12-14T23:30:00Z', rollover_at: '2026-12-15T06:00:00Z', closed_at: null, status,
  };
}

export function boardFixture(status: Week['status'] = 'open', meName = 'Jonathan'): Board {
  const now = status === 'open' ? '2026-12-10T18:00:00Z' : status === 'locked' ? '2026-12-14T18:58:00Z' : '2026-12-15T00:30:00Z';
  return {
    now,
    me: { member_id: meName === 'Jonathan' ? 1 : 2, name: meName, hue: meName === 'Jonathan' ? 330 : 198, is_admin: meName === 'Jonathan' },
    week: weekFixture(status),
    topics: topicsFixture(status !== 'open').slice(status === 'open' ? 3 : 0),
    members: [
      { id: 1, name: 'Jonathan', hue: 330 }, { id: 2, name: 'Jason', hue: 198 }, { id: 3, name: 'Jayce', hue: 262 }, { id: 4, name: 'Darris', hue: 158 },
    ],
  };
}

export function rosterFixture(): RosterRow[] {
  return [
    { id: 1, name: 'Jonathan', note: null, hue: 330, active: true, linked: true, linked_at: '2026-12-01T15:00:00Z', email: 'admin@example.com', handle: 'jonathan', is_admin: true, is_me: true },
    { id: 2, name: 'Jason', note: null, hue: 198, active: true, linked: true, linked_at: '2026-12-01T15:00:00Z', email: 'jason@example.com', handle: 'jason', is_admin: false, is_me: false },
    { id: 3, name: 'Jayce', note: null, hue: 262, active: true, linked: false, linked_at: null, email: null, handle: null, is_admin: false, is_me: false },
    { id: 4, name: 'Darris', note: null, hue: 158, active: true, linked: false, linked_at: null, email: null, handle: null, is_admin: false, is_me: false, code_pending: true, code_created_at: '2026-12-05T18:00:00Z' },
    { id: 5, name: 'Jay J', note: 'is this Jay Henry?', hue: 24, active: true, linked: false, linked_at: null, email: null, handle: null, is_admin: false, is_me: false },
  ];
}

export function eventsFixture(): EventRow[] {
  return [
    { id: 5, at: '2026-12-14T18:58:00Z', who: 'Jayce', kind: 'selected', detail: 'Selected “A defense of the group project” as 3' },
    { id: 4, at: '2026-12-14T18:52:00Z', who: 'Jonathan', kind: 'member_edited', detail: 'Linked Jason’s account' },
    { id: 3, at: '2026-12-14T18:41:00Z', who: 'Darris', kind: 'selected', detail: 'Selected “Do we still need to own movies?” as 2' },
    { id: 2, at: '2026-12-14T18:40:00Z', who: 'Jason', kind: 'selected', detail: 'Selected “Why self-checkout lanes are disappearing” as 1' },
    { id: 1, at: '2026-12-11T22:31:00Z', who: 'Darris', kind: 'topic_added', detail: 'Added “A defense of the group project”' },
  ];
}

export function pastWeeksFixture(): PastWeekRow[] {
  return [
    { show_date: '2026-12-07', show_at: '2026-12-07T23:30:00Z', closed_at: null, topic_count: 12, pick_count: 5 },
    { show_date: '2026-11-30', show_at: '2026-11-30T23:30:00Z', closed_at: null, topic_count: 9, pick_count: 5 },
    { show_date: '2026-11-23', show_at: '2026-11-23T23:30:00Z', closed_at: null, topic_count: 14, pick_count: 5 },
    { show_date: '2026-11-16', show_at: '2026-11-16T23:30:00Z', closed_at: null, topic_count: 8, pick_count: 5 },
  ];
}

export function pastWeekFixture(): PastWeek {
  return { now: '2026-12-15T00:30:00Z', week: weekFixture('archived'), topics: topicsFixture(true) };
}

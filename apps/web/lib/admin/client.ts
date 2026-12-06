/**
 * Admin dashboard data access: thin wrappers over the admin_* RPCs, called as the signed-in
 * admin. The database enforces who may call them (require_admin); this file only shapes calls.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AdminEvent, AppEvents, ContentData, EventKind, Overview, PeopleSort, PersonDetail, PersonRow } from './types';

export interface AdminApi {
  amIAdmin(): Promise<boolean>;
  overview(days: number, tz: string): Promise<Overview>;
  appEvents(days: number, tz: string): Promise<AppEvents>;
  people(opts: { query?: string; sort?: PeopleSort; limit?: number; offset?: number }): Promise<{ total: number; rows: PersonRow[] }>;
  person(id: string, tz: string): Promise<PersonDetail | null>;
  events(opts?: { user?: string | null; limit?: number; before?: string | null; kinds?: EventKind[] | null }): Promise<AdminEvent[]>;
  content(days: number, tz: string): Promise<ContentData>;
}

export function createAdminApi(sb: SupabaseClient): AdminApi {
  async function call<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await sb.rpc(fn, args);
    if (error) throw new Error(error.message || `Couldn’t load ${fn}.`);
    return data as T;
  }
  return {
    amIAdmin: async () => (await call<boolean | null>('am_i_admin')) === true,
    overview: (days, tz) => call<Overview>('admin_overview', { p_days: days, p_tz: tz }),
    appEvents: (days, tz) => call<AppEvents>('admin_app_events', { p_days: days, p_tz: tz }),
    people: async ({ query, sort = 'joined', limit = 50, offset = 0 }) => {
      const r = await call<{ total: number; rows: PersonRow[] | null }>('admin_people', {
        p_query: query?.trim() || null, p_sort: sort, p_limit: limit, p_offset: offset,
      });
      return { total: r?.total ?? 0, rows: r?.rows ?? [] };
    },
    person: (id, tz) => call<PersonDetail | null>('admin_person', { p_id: id, p_tz: tz }),
    events: async ({ user = null, limit = 100, before = null, kinds = null } = {}) =>
      (await call<AdminEvent[] | null>('admin_events', { p_user: user, p_limit: limit, p_before: before, p_kinds: kinds?.length ? kinds : null })) ?? [],
    content: (days, tz) => call<ContentData>('admin_content', { p_days: days, p_tz: tz }),
  };
}

/** The viewer's own time zone, so "today" on the dashboard is their today. */
export function viewerTimeZone(fallback = 'America/Chicago'): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || fallback;
  } catch {
    return fallback;
  }
}

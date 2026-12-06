-- Admin dashboard: first-party app events (track_event) per name and per day, for the period.
-- Counts and distinct people only; event props are not returned. Admins only.

create or replace function public.admin_app_events(p_days integer default 30, p_tz text default 'America/Chicago')
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_tz text := public.admin_tz(p_tz);
  v_days integer := least(greatest(coalesce(p_days, 30), 1), 365);
  v_from date;
  v_since timestamptz;
  v jsonb;
begin
  perform public.require_admin();
  v_from := (now() at time zone v_tz)::date - (v_days - 1);
  v_since := v_from::timestamp at time zone v_tz;

  select jsonb_build_object(
    'totals', (select coalesce(jsonb_agg(jsonb_build_object('name', name, 'n', n, 'people', people) order by n desc), '[]'::jsonb)
               from (select name, count(*) as n, count(distinct user_id) as people
                     from public.analytics_events where created_at >= v_since group by 1) t),
    'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'name', name, 'n', n, 'people', people) order by d, name), '[]'::jsonb)
              from (select (created_at at time zone v_tz)::date as d, name, count(*) as n, count(distinct user_id) as people
                    from public.analytics_events where created_at >= v_since group by 1, 2) x)
  ) into v;
  return v;
end $$;

revoke execute on function public.admin_app_events(integer, text) from public, anon;
grant execute on function public.admin_app_events(integer, text) to authenticated;

-- Remember that someone has seen the kids' privacy and getting-help window on their own profile,
-- so it opens by itself once per account (not once per device). Same function as before, with
-- one more allowed boolean key: care_notice_seen.

create or replace function public.update_my_settings(p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_clean jsonb;
  v_push jsonb;
begin
  if v_uid is null then raise exception 'Sign in first.' using errcode = '28000'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_clean
  from jsonb_each(coalesce(p_patch, '{}'::jsonb))
  where (key in ('narrator', 'earcons', 'autoplay', 'hands_free_voice', 'prefer_bluetooth_mic', 'care_notice_seen') and jsonb_typeof(value) = 'boolean')
     or (key = 'playback_rate' and jsonb_typeof(value) = 'number' and (value #>> '{}')::numeric between 0.5 and 3);
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into v_push
  from jsonb_each(case when jsonb_typeof(p_patch -> 'push') = 'object' then p_patch -> 'push' else '{}'::jsonb end)
  where key in ('replies', 'comments', 'follows', 'likes', 'moderation') and jsonb_typeof(value) = 'boolean';
  insert into public.user_settings (user_id) values (v_uid) on conflict (user_id) do nothing;
  update public.user_settings set
    settings = (coalesce(settings, '{}'::jsonb) || v_clean)
      || jsonb_build_object('push', coalesce(settings -> 'push', '{}'::jsonb) || v_push),
    updated_at = now()
  where user_id = v_uid;
  return public.get_my_settings();
end $$;

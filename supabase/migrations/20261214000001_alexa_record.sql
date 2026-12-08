-- Record a pod from Alexa (20261214000001).
-- Alexa skills can't capture a person's voice, so "Alexa, tell podden I have a thought" (or
-- "reply" while a pod plays) asks for a push to that person's phone app and browsers that opens
-- the recorder (or the reply recorder for the pod they were hearing). The pushes go out through
-- the same claim-based sender as every other push: claim_push_batch(), now with a third part.

create table public.record_prompts (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  reply_to uuid references public.blurbs (id) on delete set null,
  source text not null default 'alexa' check (source in ('alexa', 'device')),
  created_at timestamptz not null default now(),
  pushed_at timestamptz
);
create index record_prompts_pending_idx on public.record_prompts (created_at) where pushed_at is null;
create index record_prompts_user_idx on public.record_prompts (user_id, created_at desc);
alter table public.record_prompts enable row level security;
revoke all on public.record_prompts from public, anon, authenticated;

-- For the Alexa endpoint (service role, acting for a linked Alexa account): queue a "tap to
-- record" push. A pod to reply to only counts while it's up. Nothing is queued when the person has
-- no phone app or browser with push on. While one is still waiting to go out, a new ask replaces
-- its target (the latest "reply" / "I have a thought" wins) instead of sending two. At most 6 a
-- minute, so a stuck speaker can't flood a phone. Returns how many devices it reaches and what the
-- push that goes out will open, so Alexa says exactly that.
create or replace function public.request_record_prompt(p_user uuid, p_reply_to uuid default null, p_source text default 'alexa')
returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_apps integer; v_browsers integer; v_reply uuid; v_pending bigint; v_queued boolean := false;
  v_source text := case when p_source in ('alexa', 'device') then p_source else 'alexa' end;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user and banned_at is null) then
    raise exception 'No such account.' using errcode = 'P0002';
  end if;
  -- One ask at a time per person, so two at once can't both insert.
  perform pg_advisory_xact_lock(hashtext('public.request_record_prompt'), hashtext(p_user::text));
  select count(*) into v_apps from public.push_tokens where user_id = p_user;
  select count(*) into v_browsers from public.web_push_subs where user_id = p_user;
  if p_reply_to is not null then
    select b.id into v_reply from public.blurbs b where b.id = p_reply_to and b.status = 'ready';
  end if;
  if v_apps + v_browsers > 0 then
    select id into v_pending from public.record_prompts
    where user_id = p_user and pushed_at is null and created_at > now() - interval '5 minutes'
    order by created_at desc limit 1;
    if v_pending is not null then
      update public.record_prompts set reply_to = v_reply, source = v_source where id = v_pending;
      v_queued := true;
    elsif (select count(*) from public.record_prompts where user_id = p_user and created_at > now() - interval '1 minute') < 6 then
      insert into public.record_prompts (user_id, reply_to, source) values (p_user, v_reply, v_source);
      v_queued := true;
    end if;
  end if;
  delete from public.record_prompts where created_at < now() - interval '1 day';
  return jsonb_build_object('app_devices', v_apps, 'browsers', v_browsers, 'reply_to', v_reply, 'queued', v_queued);
end $$;

-- ------------------------------------------------------------------ push: phone app and browsers
-- As in 20261213000001 (notifications + test pushes), plus record prompts: type 'record', with
-- reply_to and the replied-to pod's title and speaker (never the speaker of an anonymous pod).
create or replace function public.claim_push_batch(p_limit integer default 100) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v jsonb; v_tests jsonb; v_prompts jsonb;
begin
  with claimed as (
    update public.notifications n set pushed_at = now()
    where n.id in (
      select id from public.notifications
      where pushed_at is null and created_at > now() - interval '24 hours'
      order by created_at
      limit least(greatest(coalesce(p_limit, 100), 1), 500)
      for update skip locked
    )
    returning n.id, n.user_id, n.actor_id, n.type, n.message, n.blurb_id, n.created_at
  ), enriched as (
    select c.*, public.notification_category(c.type::text) as category from claimed c
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'notification_id', e.id, 'user_id', e.user_id, 'type', e.type, 'message', e.message,
      'actor_name', case when a.id is null then null else coalesce(nullif(a.display_name, ''), '@' || a.handle) end,
      'actor_handle', a.handle,
      'blurb_id', e.blurb_id, 'blurb_title', b.title,
      'tokens', (select jsonb_agg(t.token order by t.updated_at desc) from public.push_tokens t where t.user_id = e.user_id),
      'web', (select jsonb_agg(jsonb_build_object('id', w.id, 'endpoint', w.endpoint, 'p256dh', w.p256dh, 'auth', w.auth) order by w.id)
              from public.web_push_subs w where w.user_id = e.user_id)
    ) order by e.created_at), '[]'::jsonb)
  into v
  from enriched e
  left join public.profiles a on a.id = e.actor_id
  left join public.blurbs b on b.id = e.blurb_id
  left join public.user_settings s on s.user_id = e.user_id
  where (exists (select 1 from public.push_tokens t where t.user_id = e.user_id)
         or exists (select 1 from public.web_push_subs w where w.user_id = e.user_id))
    and coalesce((s.settings -> 'push' ->> e.category)::boolean, e.category <> 'likes');

  with tests as (
    update public.push_tests t set pushed_at = now()
    where t.id in (select id from public.push_tests where pushed_at is null and created_at > now() - interval '10 minutes'
                   order by created_at limit 50 for update skip locked)
    returning t.id, t.user_id
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'notification_id', null, 'user_id', t.user_id, 'type', 'test', 'message', null, 'actor_name', null, 'actor_handle', null,
      'blurb_id', null, 'blurb_title', null,
      'tokens', (select jsonb_agg(x.token order by x.updated_at desc) from public.push_tokens x where x.user_id = t.user_id),
      'web', (select jsonb_agg(jsonb_build_object('id', w.id, 'endpoint', w.endpoint, 'p256dh', w.p256dh, 'auth', w.auth) order by w.id)
              from public.web_push_subs w where w.user_id = t.user_id))), '[]'::jsonb)
  into v_tests
  from tests t;

  -- Record prompts are only worth sending while the person is still standing at the speaker.
  with prompts as (
    update public.record_prompts r set pushed_at = now()
    where r.id in (select id from public.record_prompts where pushed_at is null and created_at > now() - interval '5 minutes'
                   order by created_at limit 50 for update skip locked)
    returning r.id, r.user_id, r.reply_to, r.source, r.created_at
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'notification_id', null, 'user_id', p.user_id, 'type', 'record', 'message', p.source,
      'actor_name', case when a.id is null then null else coalesce(nullif(a.display_name, ''), '@' || a.handle) end,
      'actor_handle', a.handle,
      'blurb_id', null, 'blurb_title', b.title, 'reply_to', b.id,
      'tokens', (select jsonb_agg(x.token order by x.updated_at desc) from public.push_tokens x where x.user_id = p.user_id),
      'web', (select jsonb_agg(jsonb_build_object('id', w.id, 'endpoint', w.endpoint, 'p256dh', w.p256dh, 'auth', w.auth) order by w.id)
              from public.web_push_subs w where w.user_id = p.user_id)
    ) order by p.created_at), '[]'::jsonb)
  into v_prompts
  from prompts p
  left join public.blurbs b on b.id = p.reply_to and b.status = 'ready'
  left join public.profiles a on a.id = b.author_id and not b.is_anonymous;

  return v || v_tests || v_prompts;
end $$;

revoke execute on function public.request_record_prompt(uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.request_record_prompt(uuid, uuid, text) to service_role;
revoke execute on function public.claim_push_batch(integer) from public, anon, authenticated;
grant execute on function public.claim_push_batch(integer) to service_role;

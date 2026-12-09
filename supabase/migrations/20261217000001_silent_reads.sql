-- Silent reads: a pod read with the sound off (big captions only).
--
-- The feed now starts silent for new visitors, so a pod can be read without ever being heard.
-- That is NOT a listen: it must not count towards listen_count, completions or ranking. It is
-- recorded here on its own, so it can be looked at before deciding whether ranking should ever
-- use it. Turning the sound on part-way is reported as an ordinary listen (record_listen), for
-- the part that was heard.
--
--  * public.reads              one row per read by a signed-in person (deleted with their account)
--  * blurbs.read_count         people who read the pod (first read each)
--  * blurbs.read_complete_count  …and reached the end
--  * blurbs.anon_read_count    reads by visitors who aren't signed in (no row kept)
--  * public.record_read(...)   the one way in; same shape as record_listen
--
-- Nothing else reads these columns: feeds, scores and the dashboards are unchanged.
-- (Word-level caption timings need no schema change: they live inside transcript_segments.)

create table if not exists public.reads (
  id bigint generated always as identity primary key,
  blurb_id uuid not null references public.blurbs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  read_ms integer not null check (read_ms >= 0),
  completed boolean not null default false,
  source text not null default 'feed',
  created_at timestamptz not null default now()
);
create index if not exists reads_user_blurb_idx on public.reads (user_id, blurb_id);
create index if not exists reads_blurb_recent_idx on public.reads (blurb_id, created_at desc);

alter table public.reads enable row level security;
revoke all on public.reads from anon, authenticated;

alter table public.blurbs
  add column if not exists read_count integer not null default 0,
  add column if not exists read_complete_count integer not null default 0,
  add column if not exists anon_read_count integer not null default 0;

create or replace function public.record_read(
  p_blurb_id uuid,
  p_read_ms integer,
  p_completed boolean default false,
  p_source text default 'feed',
  p_user_id uuid default null
) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_user uuid := public.effective_viewer(p_user_id);
  v_duration integer;
  v_read integer := greatest(0, coalesce(p_read_ms, 0));
  v_completed boolean;
  v_prev boolean;
  v_prev_completed boolean;
  v_recent bigint;
begin
  select duration_ms into v_duration from public.blurbs where id = p_blurb_id and status = 'ready';
  if v_duration is null or v_read < 1000 then return; end if;

  if v_user is null or public.user_status_problem(v_user) is not null then
    update public.blurbs set anon_read_count = anon_read_count + 1 where id = p_blurb_id;
    return;
  end if;

  v_read := least(v_read, v_duration);
  -- Plausibility, as for listens: no more than ~2.2× wall-clock in 10 minutes, and no bursts.
  select coalesce(sum(read_ms), 0) into v_recent from public.reads
  where user_id = v_user and created_at > now() - interval '10 minutes';
  if v_recent + v_read > 1320000 then return; end if;
  if exists (
    select 1 from public.reads where user_id = v_user and blurb_id = p_blurb_id and created_at > now() - interval '5 seconds'
  ) then return; end if;

  v_completed := coalesce(p_completed, false) or v_read >= v_duration * 0.9;
  select bool_or(true), bool_or(completed) into v_prev, v_prev_completed
  from public.reads where user_id = v_user and blurb_id = p_blurb_id;

  insert into public.reads (blurb_id, user_id, read_ms, completed, source)
  values (p_blurb_id, v_user, v_read, v_completed, left(coalesce(p_source, 'feed'), 32));

  update public.blurbs set
    read_count = read_count + case when coalesce(v_prev, false) then 0 else 1 end,
    read_complete_count = read_complete_count + case when v_completed and not coalesce(v_prev_completed, false) then 1 else 0 end
  where id = p_blurb_id;
end $$;

revoke all on function public.record_read(uuid, integer, boolean, text, uuid) from public;
grant execute on function public.record_read(uuid, integer, boolean, text, uuid) to anon, authenticated, service_role;

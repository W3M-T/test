-- Raise the share-video queue cap from 200 to 2000.
--
-- The cap was there so renders could never crowd out new pods. The worker now runs renders in
-- their own lane (RENDER_CONCURRENCY), so new pods never wait behind them, and a cap of 200 only
-- meant that in a burst of posts most pods got no video until someone tapped Share. 2000 still
-- stops a runaway (a bug re-queuing renders) from growing the jobs table without bound.

create or replace function public.request_video_render(p_blurb public.blurbs, p_delay interval default interval '0') returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if exists (select 1 from public.jobs where type = 'render_video' and blurb_id = p_blurb.id and status in ('queued', 'running')) then
    return true;
  end if;
  -- A pod whose render keeps failing isn't retried more than once an hour.
  if exists (select 1 from public.jobs where type = 'render_video' and blurb_id = p_blurb.id and status = 'failed'
             and updated_at > now() - interval '1 hour') then
    return false;
  end if;
  -- Bounded queue: stops a runaway; renders have their own worker lane, so they never delay new pods.
  if (select count(*) from public.jobs where type = 'render_video' and status = 'queued') >= 2000 then
    return false;
  end if;
  insert into public.jobs (type, blurb_id, run_after) values ('render_video', p_blurb.id, now() + p_delay);
  return true;
end $$;

revoke execute on function public.request_video_render(public.blurbs, interval) from public, anon, authenticated;

-- Share videos are for the pod's owner: only the author can get (download or share) a pod's
-- captioned video. Everyone else, signed in or not, shares the pod's link instead.
-- pod_video() answers {status: 'owner_only'} for anyone but the author.
create or replace function public.pod_video(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare v_blurb public.blurbs;
begin
  select * into v_blurb from public.blurbs where id = p_id;
  if v_blurb.id is null then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if auth.uid() is null or v_blurb.author_id is distinct from auth.uid() then
    return jsonb_build_object('status', 'owner_only');
  end if;
  if not public.video_eligible(v_blurb) or not public.can_view_blurb(v_blurb, auth.uid()) then
    return jsonb_build_object('status', 'unavailable');
  end if;
  if v_blurb.video_url is not null and v_blurb.video_key = public.video_key(v_blurb) then
    return jsonb_build_object('status', 'ready', 'url', v_blurb.video_url);
  end if;
  if public.request_video_render(v_blurb) then
    return jsonb_build_object('status', 'rendering');
  end if;
  return jsonb_build_object('status', 'unavailable');
end $$;

revoke execute on function public.pod_video(uuid) from public;
grant execute on function public.pod_video(uuid) to anon, authenticated, service_role;

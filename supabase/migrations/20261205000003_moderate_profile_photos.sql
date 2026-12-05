-- Profile photos are screened like bios: changing the photo queues the same moderate_profile job
-- (the worker checks the image with OpenAI moderation and removes a flagged photo).
-- Removing a photo (avatar_url → null) needs no screening.
create or replace function public.enqueue_profile_moderation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and (new.display_name is distinct from old.display_name
          or new.bio is distinct from old.bio
          or (new.avatar_url is not null and new.avatar_url is distinct from old.avatar_url)) then
    insert into public.jobs (type, payload) values ('moderate_profile', jsonb_build_object('profile_id', new.id));
  end if;
  return new;
end $$;

drop trigger if exists profiles_moderate on public.profiles;
create trigger profiles_moderate after update of display_name, bio, avatar_url on public.profiles
  for each row execute function public.enqueue_profile_moderation();

revoke execute on function public.enqueue_profile_moderation() from public, anon, authenticated;

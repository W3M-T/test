-- Poddn security: RLS, grants, storage buckets, realtime.
-- Principle: clients read through security-definer RPCs (which mask anonymous authors and
-- enforce visibility), and write either through RPCs or narrowly-scoped RLS policies.

alter table public.topics enable row level security;
alter table public.profiles enable row level security;
alter table public.user_settings enable row level security;
alter table public.push_tokens enable row level security;
alter table public.blurbs enable row level security;
alter table public.listens enable row level security;
alter table public.follows enable row level security;
alter table public.likes enable row level security;
alter table public.collections enable row level security;
alter table public.saves enable row level security;
alter table public.shares enable row level security;
alter table public.comments enable row level security;
alter table public.notifications enable row level security;
alter table public.blocks enable row level security;
alter table public.reports enable row level security;
alter table public.jobs enable row level security;
alter table public.device_links enable row level security;
alter table public.device_tokens enable row level security;
alter table public.device_link_attempts enable row level security;

-- Topics: public reference data.
create policy topics_read on public.topics for select using (true);

-- Profiles: public read; owners may edit a safe subset of columns.
create policy profiles_read on public.profiles for select using (true);
create policy profiles_update_own on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke update on public.profiles from anon, authenticated;
grant update (handle, display_name, bio, avatar_url, topics, onboarded_at) on public.profiles to authenticated;
revoke insert, delete on public.profiles from anon, authenticated;

-- Settings + push tokens: private to the owner.
create policy settings_own on public.user_settings for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy push_tokens_own on public.push_tokens for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Blurbs: authors can read their own rows (for upload status + realtime). Everything
-- else goes through get_feed / get_blurb / etc. Writes only via RPCs.
create policy blurbs_read_own on public.blurbs for select to authenticated using (author_id = (select auth.uid()));
revoke insert, update, delete on public.blurbs from anon, authenticated;

-- Listens: RPC only.
revoke all on public.listens from anon, authenticated;

-- Follows
create policy follows_read on public.follows for select to authenticated
  using (follower_id = (select auth.uid()) or followee_id = (select auth.uid()));
create policy follows_insert on public.follows for insert to authenticated
  with check (follower_id = (select auth.uid()) and not public.is_blocked_between(follower_id, followee_id));
create policy follows_delete on public.follows for delete to authenticated using (follower_id = (select auth.uid()));

-- Likes / saves / collections
create policy likes_read_own on public.likes for select to authenticated using (user_id = (select auth.uid()));
create policy likes_insert on public.likes for insert to authenticated with check (
  user_id = (select auth.uid())
  and public.can_view_blurb_id(blurb_id, (select auth.uid()))
);
create policy likes_delete on public.likes for delete to authenticated using (user_id = (select auth.uid()));

create policy saves_read_own on public.saves for select to authenticated using (user_id = (select auth.uid()));
create policy saves_insert on public.saves for insert to authenticated with check (
  user_id = (select auth.uid())
  and public.can_view_blurb_id(blurb_id, (select auth.uid()))
);
create policy saves_update on public.saves for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy saves_delete on public.saves for delete to authenticated using (user_id = (select auth.uid()));

create policy collections_own on public.collections for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

-- Shares: RPC only (record_share).
revoke all on public.shares from anon, authenticated;

-- Comments: read via get_comments; write own.
create policy comments_read_own on public.comments for select to authenticated using (author_id = (select auth.uid()));
create policy comments_insert on public.comments for insert to authenticated with check (
  author_id = (select auth.uid())
  and source = 'app'
  and public.can_view_blurb_id(blurb_id, (select auth.uid()))
);
create policy comments_delete on public.comments for delete to authenticated using (
  author_id = (select auth.uid())
  or exists (select 1 from public.blurbs b where b.id = blurb_id and b.author_id = (select auth.uid()))
);

-- Notifications: own only, and only read_at may change.
create policy notifications_read_own on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notifications_update_own on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke insert, delete, update on public.notifications from anon, authenticated;
grant update (read_at) on public.notifications to authenticated;

-- Blocks / reports
create policy blocks_own on public.blocks for all to authenticated
  using (blocker_id = (select auth.uid())) with check (blocker_id = (select auth.uid()));
create policy reports_insert on public.reports for insert to authenticated with check (reporter_id = (select auth.uid()));
create policy reports_read_own on public.reports for select to authenticated using (reporter_id = (select auth.uid()));

-- Worker + device internals: no client access at all (RLS on, no policies).
revoke all on public.jobs, public.device_links, public.device_tokens, public.device_link_attempts from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Function privileges
-- ---------------------------------------------------------------------------
-- Internal helpers + service-role-only RPCs
revoke execute on function public.blurb_cards(uuid[], uuid) from public, anon, authenticated;
revoke execute on function public.refresh_blurb_scores() from public, anon, authenticated;
revoke execute on function public.claim_job(text, text[]) from public, anon, authenticated;
revoke execute on function public.complete_job(bigint) from public, anon, authenticated;
revoke execute on function public.fail_job(bigint, text) from public, anon, authenticated;
revoke execute on function public.start_device_link(public.device_kind, text, text, text) from public, anon, authenticated;
revoke execute on function public.poll_device_link(uuid, text, text) from public, anon, authenticated;
revoke execute on function public.resolve_device(text, public.device_kind, text) from public, anon, authenticated;
revoke execute on function public.notify(uuid, uuid, public.notification_type, uuid) from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

grant execute on function public.blurb_cards(uuid[], uuid) to service_role;
grant execute on function public.refresh_blurb_scores() to service_role;
grant execute on function public.claim_job(text, text[]) to service_role;
grant execute on function public.complete_job(bigint) to service_role;
grant execute on function public.fail_job(bigint, text) to service_role;
grant execute on function public.start_device_link(public.device_kind, text, text, text) to service_role;
grant execute on function public.poll_device_link(uuid, text, text) to service_role;
grant execute on function public.resolve_device(text, public.device_kind, text) to service_role;

-- Signed-in only
revoke execute on function public.create_blurb(uuid, text, integer, text, text, boolean, uuid, boolean, public.visibility) from public, anon;
revoke execute on function public.update_blurb(uuid, text, text, text) from public, anon;
revoke execute on function public.delete_blurb(uuid) from public, anon;
revoke execute on function public.claim_device_link(text) from public, anon;
revoke execute on function public.list_my_devices() from public, anon;
revoke execute on function public.revoke_device(uuid) from public, anon;
revoke execute on function public.get_notifications(integer, timestamptz) from public, anon;
revoke execute on function public.mark_notifications_read() from public, anon;
grant execute on function public.create_blurb(uuid, text, integer, text, text, boolean, uuid, boolean, public.visibility) to authenticated, service_role;
grant execute on function public.update_blurb(uuid, text, text, text) to authenticated, service_role;
grant execute on function public.delete_blurb(uuid) to authenticated, service_role;
grant execute on function public.claim_device_link(text) to authenticated;
grant execute on function public.list_my_devices() to authenticated;
grant execute on function public.revoke_device(uuid) to authenticated;
grant execute on function public.get_notifications(integer, timestamptz) to authenticated;
grant execute on function public.mark_notifications_read() to authenticated;

-- Public reads (anon listening is allowed — the app is listen-first)
grant execute on function public.get_feed(text, text, integer, uuid[], timestamptz, uuid) to anon, authenticated, service_role;
grant execute on function public.get_blurb(uuid, uuid) to anon, authenticated, service_role;
grant execute on function public.get_replies(uuid, integer, timestamptz, uuid) to anon, authenticated, service_role;
grant execute on function public.get_profile(text, uuid) to anon, authenticated, service_role;
grant execute on function public.get_profile_blurbs(uuid, text, integer, timestamptz, uuid) to anon, authenticated, service_role;
grant execute on function public.search_blurbs(text, integer, uuid) to anon, authenticated, service_role;
grant execute on function public.search_profiles(text, integer) to anon, authenticated, service_role;
grant execute on function public.get_comments(uuid, integer, timestamptz, uuid) to anon, authenticated, service_role;
grant execute on function public.record_listen(uuid, integer, boolean, boolean, text, text, uuid) to anon, authenticated, service_role;
grant execute on function public.record_share(uuid, text, uuid) to anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Storage
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('uploads', 'uploads', false, 104857600, array['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg', 'audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'video/mp4']),
  ('audio', 'audio', true, 52428800, array['audio/mp4', 'audio/m4a', 'audio/x-m4a', 'audio/aac', 'audio/mpeg']),
  ('avatars', 'avatars', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Raw uploads: each user writes only into uploads/{their uid}/...
create policy uploads_insert_own on storage.objects for insert to authenticated
  with check (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy uploads_read_own on storage.objects for select to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy uploads_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'uploads' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Processed audio: public read (bucket is public); only the worker (service role) writes.
create policy audio_read on storage.objects for select using (bucket_id = 'audio');

-- Avatars: public read; owners write avatars/{uid}/...
create policy avatars_read on storage.objects for select using (bucket_id = 'avatars');
create policy avatars_write_own on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_update_own on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy avatars_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ---------------------------------------------------------------------------
-- Realtime: authors watch their blurb finish processing; inbox badge updates live.
-- ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications, public.blurbs;
  end if;
end $$;

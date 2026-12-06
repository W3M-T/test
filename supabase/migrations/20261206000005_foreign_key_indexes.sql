-- Index every foreign key that had none (Supabase advisor: unindexed_foreign_keys).
--
-- Without these, a lookup by the referencing column, or a delete of the referenced row (account
-- deletion, removing a pod), scans the whole child table. Cheap now (the database is tiny), slow
-- later. Plain CREATE INDEX: these tables are small, so the brief lock is harmless.

create index if not exists blurbs_root_id_idx              on public.blurbs (root_id);
create index if not exists follows_source_blurb_id_idx     on public.follows (source_blurb_id);
create index if not exists collections_owner_id_idx        on public.collections (owner_id);
create index if not exists saves_blurb_id_idx              on public.saves (blurb_id);
create index if not exists saves_collection_id_idx         on public.saves (collection_id);
create index if not exists shares_user_id_idx              on public.shares (user_id);
create index if not exists comments_author_id_idx          on public.comments (author_id);
create index if not exists notifications_actor_id_idx      on public.notifications (actor_id);
create index if not exists notifications_blurb_id_idx      on public.notifications (blurb_id);
create index if not exists blocks_blocked_id_idx           on public.blocks (blocked_id);
create index if not exists reports_blurb_id_idx            on public.reports (blurb_id);
create index if not exists reports_comment_id_idx          on public.reports (comment_id);
create index if not exists reports_profile_id_idx          on public.reports (profile_id);
create index if not exists reports_resolved_by_idx         on public.reports (resolved_by);
create index if not exists jobs_blurb_id_idx               on public.jobs (blurb_id);
create index if not exists device_links_user_id_idx        on public.device_links (user_id);
create index if not exists device_tokens_link_id_idx       on public.device_tokens (link_id);
create index if not exists anon_blocks_author_id_idx       on public.anon_blocks (author_id);
create index if not exists anon_blocks_source_blurb_id_idx on public.anon_blocks (source_blurb_id);
create index if not exists mod_actions_moderator_id_idx    on public.mod_actions (moderator_id);
create index if not exists staff_invites_claimed_by_idx    on public.staff_invites (claimed_by);

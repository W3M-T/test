-- WWTB chat: link previews carry a thumbnail (from the video or audio site's oEmbed reply), so a
-- shared video shows its picture and title in the chat.

alter table wwtb.messages add column if not exists link_image text
  check (link_image is null or (char_length(link_image) <= 1000 and link_image ~ '^https://[^[:space:]]+$'));

-- A new link, a re-queued preview or a deleted message drops the old thumbnail.
create or replace function wwtb.messages_link_image_reset() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.link_url is distinct from old.link_url or new.deleted_at is not null
     or (new.link_status = 'pending' and old.link_status is distinct from 'pending') then
    new.link_image := null;
  end if;
  return new;
end $$;
drop trigger if exists messages_link_image_reset on wwtb.messages;
create trigger messages_link_image_reset before update on wwtb.messages
  for each row execute function wwtb.messages_link_image_reset();

create or replace function wwtb.chat_json(msg wwtb.messages) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', msg.id, 'kind', msg.kind, 'member_id', msg.member_id, 'member_name', m.display_name, 'member_hue', m.hue,
    'body', case when msg.deleted_at is null then msg.body else '' end,
    'images', case when msg.deleted_at is null then msg.images else '[]'::jsonb end,
    'reply', (select jsonb_build_object('id', r.id, 'member_name', coalesce(rm.display_name, case r.kind when 'ai' then 'AI summary' else 'WWTB' end),
                'body', case when r.deleted_at is null then wwtb.snippet(r.body, 140) else '' end,
                'images', case when r.deleted_at is null then jsonb_array_length(r.images) else 0 end,
                'deleted', r.deleted_at is not null)
              from wwtb.messages r left join wwtb.members rm on rm.id = r.member_id where r.id = msg.reply_to),
    'topic', (select jsonb_build_object('id', t.id, 'title', t.title, 'week_id', t.week_id) from wwtb.topics t where t.id = msg.topic_id),
    'link', case when msg.link_url is not null and msg.deleted_at is null then jsonb_build_object(
              'url', msg.link_url, 'title', msg.link_title, 'description', msg.link_description,
              'site', msg.link_site, 'image', msg.link_image, 'status', msg.link_status) end,
    'ai', case when msg.kind = 'ai' then jsonb_build_object('status', msg.ai_status, 'count', msg.ai_count,
              'requested_by', (select display_name from wwtb.members where id = msg.requested_by)) end,
    'reactions', coalesce((select jsonb_agg(jsonb_build_object('emoji', x.emoji, 'member_ids', x.ids) order by x.first)
                 from (select emoji, jsonb_agg(member_id order by created_at) ids, min(created_at) first
                       from wwtb.reactions where message_id = msg.id group by emoji) x), '[]'::jsonb),
    'created_at', msg.created_at, 'edited_at', msg.edited_at, 'deleted', msg.deleted_at is not null,
    'deleted_by_admin', msg.deleted_at is not null and msg.deleted_by is distinct from msg.member_id)
  from (select 1) one left join wwtb.members m on m.id = msg.member_id
$$;

drop function if exists public.wwtb_worker_chat_link_done(bigint, text, text, text, text);
create or replace function public.wwtb_worker_chat_link_done(p_message bigint, p_url text, p_title text, p_description text, p_site text,
  p_image text default null)
returns boolean language sql security definer set search_path = '' as $$
  with u as (
    update wwtb.messages set
      link_title = nullif(wwtb.snippet(p_title, 200), ''),
      link_description = nullif(wwtb.snippet(p_description, 300), ''),
      link_site = nullif(wwtb.snippet(p_site, 80), ''),
      link_image = case when char_length(p_image) <= 1000 and p_image ~ '^https://[^[:space:]]+$' then p_image end,
      link_status = case when nullif(btrim(coalesce(p_title, '')), '') is null and nullif(btrim(coalesce(p_description, '')), '') is null
                          and not coalesce(p_image ~ '^https://[^[:space:]]+$', false)
                         then 'failed' else 'ready' end,
      updated_at = clock_timestamp()
    where id = p_message and link_url = p_url and link_status = 'pending' and deleted_at is null
    returning 1)
  select exists (select 1 from u)
$$;
revoke execute on function public.wwtb_worker_chat_link_done(bigint, text, text, text, text, text) from public, anon, authenticated, service_role;
grant execute on function public.wwtb_worker_chat_link_done(bigint, text, text, text, text, text) to service_role;
revoke execute on function wwtb.messages_link_image_reset() from public, anon, authenticated;

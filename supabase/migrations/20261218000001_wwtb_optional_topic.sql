-- WWTB: a topic is just some context and/or a link. Both are optional, but a topic needs one of them.
-- The heading is no longer typed: it starts as the first line of the context (or the link's site)
-- and the summary job replaces it with a short AI headline. Topics written before keep their titles.

alter table wwtb.topics add column if not exists title_auto boolean not null default false;
alter table wwtb.topics drop constraint if exists topics_description_check;
alter table wwtb.topics add constraint topics_description_check check (char_length(description) <= 500);
alter table wwtb.topics drop constraint if exists topics_context_or_link;
alter table wwtb.topics add constraint topics_context_or_link check (description <> '' or link is not null);

-- A stand-in heading until the AI headline arrives: the context's first line (about 80 characters,
-- cut at a word), else the link's site name.
create or replace function wwtb.auto_title(p_description text, p_link text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text;
begin
  v := btrim(regexp_replace(split_part(coalesce(p_description, ''), E'\n', 1), '\s+', ' ', 'g'));
  if v = '' then v := btrim(regexp_replace(coalesce(p_description, ''), '\s+', ' ', 'g')); end if;
  if v <> '' then
    if char_length(v) > 80 then
      v := left(v, 80);
      if char_length(regexp_replace(v, '\s+\S*$', '')) >= 40 then v := regexp_replace(v, '\s+\S*$', ''); end if;
      v := rtrim(v, ' ,;:.-') || '…';
    end if;
    return v;
  end if;
  v := substring(coalesce(p_link, '') from '^https?://(?:www\.)?([^/:?#[:space:]]+)');
  return left(coalesce(nullif(v, ''), 'A link'), 120);
end $$;

-- Validated topic fields: trimmed, lengths checked, link http(s) only. A title is optional: when it
-- is blank, one is made from the context or link (and the caller marks it automatic).
create or replace function wwtb.clean_topic(p_title text, p_description text, p_link text,
  out title text, out description text, out link text)
language plpgsql immutable set search_path = '' as $$
begin
  title := btrim(regexp_replace(coalesce(p_title, ''), '[[:cntrl:]]+', ' ', 'g'));
  description := btrim(regexp_replace(coalesce(p_description, ''), '[\x01-\x09\x0b-\x1f\x7f]+', ' ', 'g'));
  link := nullif(btrim(coalesce(p_link, '')), '');
  if description = '' and link is null then perform wwtb.fail('Add some context or a link.'); end if;
  if char_length(title) > 120 then perform wwtb.fail('Titles can be up to 120 characters.'); end if;
  if char_length(description) > 500 then perform wwtb.fail('Context can be up to 500 characters.'); end if;
  if link is not null then
    if char_length(link) > 2000 then perform wwtb.fail('Links can be up to 2,000 characters.'); end if;
    if link !~* '^https?://[^[:space:]/?#@]+([/?#][^[:space:]]*)?$' then
      perform wwtb.fail('Links must start with http:// or https://.');
    end if;
  end if;
  if title = '' then title := wwtb.auto_title(description, link); end if;
end $$;

create or replace function wwtb.add_topic(p_uid uuid, p_week integer, p_title text, p_description text, p_link text, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare m wwtb.members; c record; v_id integer;
begin
  m := wwtb.require_member(p_uid);
  select * into c from wwtb.clean_topic(p_title, p_description, p_link);
  perform wwtb.open_week_for_update(p_week, p_now);
  if (select count(*) from wwtb.topics where week_id = p_week and member_id = m.id and withdrawn_at is null and removed_at is null) >= 20 then
    perform wwtb.fail('You''ve already added 20 topics this week. Withdraw one to add another.');
  end if;
  insert into wwtb.topics (week_id, member_id, title, title_auto, description, link, created_at)
  values (p_week, m.id, c.title, btrim(coalesce(p_title, '')) = '', c.description, c.link, p_now) returning id into v_id;
  perform wwtb.enqueue_summary(v_id, p_now);
  perform wwtb.log(p_now, m.id, m.display_name, 'topic_added', p_week, v_id, 'Added ' || wwtb.q(c.title));
  return v_id;
end $$;

create or replace function wwtb.edit_topic(p_uid uuid, p_topic integer, p_title text, p_description text, p_link text, p_now timestamptz)
returns integer language plpgsql set search_path = '' as $$
declare o record; c record;
begin
  select * into o from wwtb.own_topic_for_update(p_uid, p_topic);
  select * into c from wwtb.clean_topic(p_title, p_description, p_link);
  perform wwtb.open_week_for_update((o.t).week_id, p_now);
  update wwtb.topics set title = c.title, title_auto = btrim(coalesce(p_title, '')) = '', description = c.description,
    link = c.link, edited_at = p_now, summary = null, summary_version = summary_version + 1
  where id = p_topic;
  perform wwtb.enqueue_summary(p_topic, p_now);
  perform wwtb.log(p_now, (o.m).id, (o.m).display_name, 'topic_edited', (o.t).week_id, p_topic, 'Edited ' || wwtb.q(c.title));
  return p_topic;
end $$;

create or replace function wwtb.topic_json(t wwtb.topics, p_position integer, m wwtb.members) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'id', t.id, 'week_id', t.week_id, 'member_id', t.member_id, 'member_name', m.display_name, 'member_hue', m.hue,
    'title', t.title, 'title_auto', t.title_auto, 'description', t.description, 'link', t.link,
    'summary', t.summary, 'summary_status', t.summary_status, 'summary_note', t.summary_note,
    'summary_runs', t.summary_runs, 'summary_requested_at', t.summary_requested_at,
    'created_at', t.created_at, 'edited_at', t.edited_at, 'position', p_position)
$$;

-- The summary job also writes the headline when the title was made automatically.
create or replace function public.wwtb_summary_input(p_topic integer, p_version integer) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title', t.title, 'description', t.description, 'link', t.link, 'title_auto', t.title_auto)
  from wwtb.topics t
  where t.id = p_topic and t.summary_version = p_version and t.summary_status = 'pending'
    and t.withdrawn_at is null and t.removed_at is null
$$;

drop function if exists public.wwtb_summary_done(integer, integer, text, boolean);
create or replace function public.wwtb_summary_done(p_topic integer, p_version integer, p_summary text, p_description_only boolean,
  p_title text default null)
returns boolean language sql security definer set search_path = '' as $$
  with u as (
    update wwtb.topics set summary = left(btrim(p_summary), 800), summary_status = 'ready',
      summary_note = case when p_description_only then 'description_only' end,
      title = case
        when title_auto and btrim(regexp_replace(coalesce(p_title, ''), '[[:cntrl:]]+', ' ', 'g')) <> ''
          then left(btrim(regexp_replace(p_title, '[[:cntrl:]]+', ' ', 'g')), 120)
        else title end
    where id = p_topic and summary_version = p_version and summary_status = 'pending' and btrim(coalesce(p_summary, '')) <> ''
    returning 1)
  select exists (select 1 from u)
$$;
revoke execute on function public.wwtb_summary_done(integer, integer, text, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.wwtb_summary_done(integer, integer, text, boolean, text) to service_role;
revoke execute on function wwtb.auto_title(text, text) from public, anon, authenticated;

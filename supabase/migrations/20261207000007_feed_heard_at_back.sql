-- For You keeps pods you've already heard (to the end) and your own pods, at the back: everything
-- new comes first, then pods you've heard, then your own. Before, both were dropped, so on a quiet
-- day a signed-in person could see an empty feed that signed-out visitors didn't. The discovery
-- slots (emerging, explore) still only take pods you haven't heard.
create or replace function public.get_feed(
  p_mode text default 'for_you',
  p_topic text default null,
  p_limit integer default 10,
  p_exclude uuid[] default '{}',
  p_before timestamptz default null,
  p_viewer uuid default null,
  p_tag text default null
) returns setof public.blurb_card
language plpgsql stable security definer set search_path = public as $$
declare
  v_viewer uuid := public.effective_viewer(p_viewer);
  v_key text := v_viewer::text;
  v_limit integer := least(greatest(coalesce(p_limit, 10), 1), 50);
  v_exclude uuid[] := coalesce(p_exclude, '{}');
  v_interests text[] := (select pr.topics from public.profiles pr where pr.id = v_viewer);
  v_ids uuid[];
  v_ranked uuid[];
  v_emerging uuid[];
  v_explore uuid[];
begin
  if p_mode = 'following' then
    if v_viewer is null then return; end if;
    select coalesce(array_agg(s.id order by s.ts desc), '{}') into v_ids from (
      select b.id, coalesce(b.published_at, b.created_at) as ts
      from public.blurbs b
      join public.follows f on f.followee_id = b.author_id and f.follower_id = v_viewer
      where b.status = 'ready' and not b.author_hidden and not b.is_anonymous and (b.parent_id is null or b.is_duet)
        and (p_before is null or coalesce(b.published_at, b.created_at) < p_before)
        and not (b.id = any (v_exclude))
      order by ts desc
      limit v_limit
    ) s;
    return query select * from public.blurb_cards(v_ids, v_viewer);
    return;
  end if;

  if p_mode = 'trending' then
    select coalesce(array_agg(s.id order by s.trending_score desc, s.score desc), '{}') into v_ids from (
      select b.id, b.trending_score, b.score
      from public.blurbs b
      where b.status = 'ready' and not b.author_hidden and b.visibility = 'public' and (b.parent_id is null or b.is_duet)
        and (p_topic is null or b.topic = p_topic)
        and (p_tag is null or p_tag = any (b.tags))
        and not (b.id = any (v_exclude))
        and not public.hidden_by_block(b, v_viewer)
        and coalesce(b.published_at, b.created_at) > now() - interval '7 days'
      order by b.trending_score desc, b.score desc
      limit v_limit
    ) s;
    return query select * from public.blurb_cards(v_ids, v_viewer);
    return;
  end if;

  with aff as (
    -- What the viewer finishes listening to, by category.
    select b.topic, least(1.5, count(*)::real / nullif(sum(count(*)) over (), 0) * 1.5)::real as affinity
    from public.listens l join public.blurbs b on b.id = l.blurb_id
    where v_viewer is not null and l.user_id = v_viewer and l.completed
      and l.created_at > now() - interval '30 days' and b.topic is not null
    group by b.topic
  ), cand as (
    select b.id, b.topic, b.score, b.listen_count, coalesce(b.published_at, b.created_at) as ts,
      coalesce((select max(a.affinity) from aff a where a.topic = b.topic), 0)
        -- Tags the viewer picked as interests.
        + case when b.tags && v_interests then 0.5 else 0 end as affinity,
      exists (select 1 from public.follows f where f.follower_id = v_viewer and f.followee_id = b.author_id and not b.is_anonymous) as followed,
      -- Heard to the end, or your own: still in the feed, just after everything new.
      exists (select 1 from public.listens l where v_key is not null and l.listener_key = v_key and l.blurb_id = b.id and l.completed) as heard,
      (v_viewer is not null and b.author_id = v_viewer) as mine
    from public.blurbs b
    where b.status = 'ready' and not b.author_hidden and b.visibility = 'public' and (b.parent_id is null or b.is_duet)
      and (p_topic is null or b.topic = p_topic)
      and (p_tag is null or p_tag = any (b.tags))
      and not (b.id = any (v_exclude))
      and coalesce(b.published_at, b.created_at) > now() - interval '60 days'
      and not public.hidden_by_block(b, v_viewer)
  )
  select
    coalesce((select array_agg(id order by mine, heard, ps desc) from (
      select id, mine, heard, score * (1 + affinity) * (case when followed then 1.15 else 1 end) as ps from cand
      order by mine, heard, ps desc limit v_limit * 2) r), '{}'),
    coalesce((select array_agg(id order by rnd desc) from (
      select id, random() * (1 + affinity) as rnd from cand
      where listen_count < 50 and ts > now() - interval '72 hours' and not heard and not mine
      order by rnd desc limit v_limit) e), '{}'),
    coalesce((select array_agg(id order by score desc) from (
      select id, score from cand where affinity = 0 and p_topic is null and p_tag is null and not heard and not mine
      order by score desc limit v_limit) x), '{}')
  into v_ranked, v_emerging, v_explore;

  v_ids := public.mix_feed(v_ranked, v_emerging, v_explore, v_limit);
  return query select * from public.blurb_cards(v_ids, v_viewer);
end $$;
grant execute on function public.get_feed(text, text, integer, uuid[], timestamptz, uuid, text) to anon, authenticated, service_role;

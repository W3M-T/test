-- Parent categories + tags (20261205000004/5) and get_anonymous_status().
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
create or replace function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, false);
$$;
grant execute on all functions in schema pg_temp to anon, authenticated;

insert into auth.users (id, email, raw_user_meta_data) values
  ('a8000000-0000-0000-0000-000000000001', 'cat-adult@example.com', '{}'),
  ('a8000000-0000-0000-0000-000000000002', 'cat-new@example.com', '{}'),
  ('a8000000-0000-0000-0000-000000000003', 'cat-teen@example.com', '{}');
update public.profiles set onboarded_at = now() where id::text like 'a8000000-%';
insert into public.user_private (user_id, birthdate, age_confirmed_at) values
  ('a8000000-0000-0000-0000-000000000001', '1988-03-10', now()),
  ('a8000000-0000-0000-0000-000000000002', '1990-01-01', now()),
  ('a8000000-0000-0000-0000-000000000003', current_date - interval '16 years', now());
update public.profiles set created_at = now() - interval '10 days'
  where id in ('a8000000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000003');

do $$ begin
  assert (select array_agg(slug order by sort) from public.topics) = array['venting', 'tips', 'wins', 'questions', 'funny'], 'five categories';
  assert (select count(*) from public.tags) = 31, '31 tags';
  assert exists (select 1 from public.tags where slug = 'technology'), 'old topics live on as tags';
end $$;

-- ---------------------------------------------------------------- posting with a category + tags
select pg_temp.as_user('a8000000-0000-0000-0000-000000000001');
set role authenticated;
do $$
declare s jsonb;
begin
  perform public.create_blurb('a8100000-0000-0000-0000-000000000001', 'a8000000-0000-0000-0000-000000000001/v.m4a', 30000,
    null, 'venting', false, null, false, 'public', array['Toddlers', 'moms', ' toddlers ', '']);
  begin
    perform public.create_blurb(gen_random_uuid(), 'a8000000-0000-0000-0000-000000000001/x.m4a', 30000, null, 'technology');
    assert false, 'old topics are not categories';
  exception when invalid_parameter_value then assert sqlerrm like 'unknown category%', sqlerrm; end;
  begin
    perform public.create_blurb(gen_random_uuid(), 'a8000000-0000-0000-0000-000000000001/x.m4a', 30000, null, 'tips',
      false, null, false, 'public', array['newborns', 'made-up']);
    assert false, 'unknown tags refused';
  exception when invalid_parameter_value then assert sqlerrm like 'unknown tag made-up%', sqlerrm; end;
  begin
    perform public.create_blurb(gen_random_uuid(), 'a8000000-0000-0000-0000-000000000001/x.m4a', 30000, null, 'tips',
      false, null, false, 'public', array['newborns', 'toddlers', 'teens', 'dads', 'moms', 'food']);
    assert false, 'more than 5 tags refused';
  exception when invalid_parameter_value then assert sqlerrm like '%up to 5 tags%', sqlerrm; end;
  -- Positional callers from before tags still work.
  perform public.create_blurb('a8100000-0000-0000-0000-000000000002', 'a8000000-0000-0000-0000-000000000001/w.m4a', 30000, null, 'wins');

  s := public.get_anonymous_status();
  assert (s ->> 'allowed')::boolean and (s ->> 'remaining_today')::int = 3, 'adult, 10-day-old account can post anonymously: ' || s::text;
  perform public.create_blurb('a8100000-0000-0000-0000-000000000003', 'a8000000-0000-0000-0000-000000000001/a1.m4a', 30000, null, 'venting', true);
  perform public.create_blurb('a8100000-0000-0000-0000-000000000004', 'a8000000-0000-0000-0000-000000000001/a2.m4a', 30000, null, 'venting', true);
  s := public.get_anonymous_status();
  assert (s ->> 'remaining_today')::int = 1, 'two used, one left';
  perform public.create_blurb('a8100000-0000-0000-0000-000000000005', 'a8000000-0000-0000-0000-000000000001/a3.m4a', 30000, null, 'venting', true);
  s := public.get_anonymous_status();
  assert not (s ->> 'allowed')::boolean and s ->> 'code' = 'daily_limit' and s ->> 'reason' = 'You can post 3 anonymous pods a day.'
    and (s ->> 'available_at')::timestamptz > now() + interval '23 hours', 'daily limit, with when it frees up: ' || s::text;
  begin
    perform public.create_blurb(gen_random_uuid(), 'a8000000-0000-0000-0000-000000000001/a4.m4a', 30000, null, 'venting', true);
    assert false, 'fourth anonymous pod refused';
  exception when sqlstate '53400' then assert sqlerrm = 'You can post 3 anonymous pods a day.', sqlerrm; end;
end $$;
reset role;
do $$ begin
  assert (select tags from public.blurbs where id = 'a8100000-0000-0000-0000-000000000001') = array['toddlers', 'moms'],
    'tags lower-cased, trimmed, de-duplicated in order';
  assert (select tags from public.blurbs where id = 'a8100000-0000-0000-0000-000000000002') = '{}', 'no tags by default';
end $$;

-- New account / teen: told why, before recording.
select pg_temp.as_user('a8000000-0000-0000-0000-000000000002');
set role authenticated;
do $$
declare s jsonb := public.get_anonymous_status();
begin
  assert not (s ->> 'allowed')::boolean and s ->> 'code' = 'new_account'
    and (s ->> 'available_at')::timestamptz between now() + interval '71 hours' and now() + interval '73 hours', 'new account: ' || s::text;
end $$;
reset role;
select pg_temp.as_user('a8000000-0000-0000-0000-000000000003');
set role authenticated;
do $$
declare s jsonb := public.get_anonymous_status();
begin
  assert not (s ->> 'allowed')::boolean and s ->> 'code' = 'age' and s ->> 'reason' = 'Anonymous posting is for people 18 and older.', 'teen: ' || s::text;
  begin
    perform public.create_blurb(gen_random_uuid(), 'a8000000-0000-0000-0000-000000000003/t.m4a', 30000, null, 'wins', true);
    assert false, 'teens cannot post anonymously';
  exception when insufficient_privilege then assert sqlerrm like 'Anonymous posting is for people 18%', sqlerrm; end;
  -- ...but can post under their name, with tags.
  perform public.create_blurb('a8100000-0000-0000-0000-000000000006', 'a8000000-0000-0000-0000-000000000003/t2.m4a', 30000,
    null, 'wins', false, null, false, 'public', array['teens']);
end $$;
reset role;

-- ---------------------------------------------------------------- feed by tag, cards carry tags
update public.blurbs set status = 'ready', published_at = now(), audio_bucket = 'audio', audio_url = 'https://x/a.mp3'
  where id::text like 'a8100000-%';
select pg_temp.as_anon();
set role anon;
do $$
declare c public.blurb_card;
begin
  assert (select count(*) from public.get_feed('for_you', null, 20, '{}', null, null, 'toddlers')) = 1, 'tag feed (for you)';
  assert (select count(*) from public.get_feed('trending', null, 20, '{}', null, null, 'teens')) = 1, 'tag feed (trending)';
  assert (select count(*) from public.get_feed('for_you', 'venting', 20, '{}', null, null, 'moms')) = 1, 'category + tag';
  assert (select count(*) from public.get_feed('for_you', 'wins', 20, '{}', null, null, 'moms')) = 0, 'category + tag, no match';
  select * into c from public.get_feed('for_you', null, 20, '{}', null, null, 'toddlers');
  assert c.tags = array['toddlers', 'moms'] and c.topic = 'venting', 'card has category and tags';
  select * into c from public.get_feed('for_you', 'venting', 20, '{}', null, null, null) where is_anonymous limit 1;
  assert c.author ->> 'id' is null, 'anonymous still masked';
end $$;
reset role;

-- ---------------------------------------------------------------- interests are tags
insert into auth.users (id, email, raw_user_meta_data) values ('a8000000-0000-0000-0000-000000000004', 'cat-onb@example.com', '{}');
select pg_temp.as_user('a8000000-0000-0000-0000-000000000004');
set role authenticated;
do $$
declare r jsonb := public.complete_onboarding('cat.parent', 'Cat', array['toddlers', 'dads', 'venting', 'nope'], '1991-06-01');
begin
  assert r -> 'topics' = '["dads", "toddlers"]'::jsonb, 'interests keep known tags only: ' || (r -> 'topics')::text;
end $$;
reset role;

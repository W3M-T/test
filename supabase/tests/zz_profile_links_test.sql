-- Profile links (20261215000001): people list a website and socials on their own profile. Only
-- canonical https links to the right site are stored; changes are screened; moderators see them
-- and "clear profile" removes them.
create or replace function pg_temp.as_user(p_id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
$$;
create or replace function pg_temp.rejected(p_sql text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when insufficient_privilege or check_violation or not_null_violation then
  return true;
end $$;
-- "update my profile set <assignment>" refused?
create or replace function pg_temp.refused(p_set text) returns boolean language sql as $$
  select pg_temp.rejected('update public.profiles set ' || p_set || $q$ where id = '1f000000-0000-0000-0000-000000000001'$q$);
$$;
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into auth.users (id, email, raw_user_meta_data) values
  ('1f000000-0000-0000-0000-000000000001', 'plinks-a@example.com', '{}'),
  ('1f000000-0000-0000-0000-000000000002', 'plinks-b@example.com', '{}'),
  ('1f000000-0000-0000-0000-000000000003', 'plinks-mod@example.com', '{}');
update public.profiles set onboarded_at = now() where id::text like '1f000000-%';
update public.profiles set role = 'moderator' where id = '1f000000-0000-0000-0000-000000000003';
delete from public.jobs where type = 'moderate_profile';

-- the patterns themselves
do $$ begin
  assert public.profile_web_url_ok('https://mayatalks.com'), 'bare site';
  assert public.profile_web_url_ok('https://shop.mayatalks.co.uk/links?ref=poddn#top'), 'path, query, fragment';
  assert public.profile_web_url_ok('https://xn--mnchen-3ya.de/'), 'punycode host';
  assert not public.profile_web_url_ok('http://mayatalks.com'), 'http refused';
  assert not public.profile_web_url_ok('javascript:alert(1)'), 'javascript: refused';
  assert not public.profile_web_url_ok('data:text/html,hi'), 'data: refused';
  assert not public.profile_web_url_ok('https://127.0.0.1/admin'), 'IP refused';
  assert not public.profile_web_url_ok('https://localhost/x'), 'localhost refused';
  assert not public.profile_web_url_ok('https://mayatalks.com:8443/'), 'port refused';
  assert not public.profile_web_url_ok('https://user:pw@mayatalks.com/'), 'login refused';
  assert not public.profile_web_url_ok('https://mayatalks.com/a b'), 'space refused';
  assert not public.profile_web_url_ok('https://mayatalks.com/"><script>'), 'markup refused';
  assert not public.profile_web_url_ok(E'https://mayatalks.com/\nhttps://evil.example'), 'newline refused';
  assert not public.profile_web_url_ok('https://bit.ly/3xYz'), 'shortener refused';
  assert not public.profile_web_url_ok('https://mayatalks.com/' || repeat('a', 200)), 'over 200 characters refused';
  assert not public.profile_web_url_ok(null), 'null refused';
  assert public.profile_social_url_ok('instagram', 'https://www.instagram.com/maya.talks'), 'instagram';
  assert public.profile_social_url_ok('tiktok', 'https://www.tiktok.com/@maya.talks'), 'tiktok';
  assert public.profile_social_url_ok('youtube', 'https://www.youtube.com/@mayatalks'), 'youtube';
  assert public.profile_social_url_ok('facebook', 'https://www.facebook.com/profile.php?id=1000123'), 'facebook id';
  assert public.profile_social_url_ok('x', 'https://x.com/maya_talks'), 'x';
  assert public.profile_social_url_ok('threads', 'https://www.threads.com/@maya.talks'), 'threads';
  assert public.profile_social_url_ok('linkedin', 'https://www.linkedin.com/in/maya-okafor-1a2b3c'), 'linkedin';
  assert public.profile_social_url_ok('pinterest', 'https://www.pinterest.com/mayatalks'), 'pinterest';
  assert public.profile_social_url_ok('substack', 'https://mayatalks.substack.com'), 'substack';
  assert public.profile_social_url_ok('podcast', 'https://podcasts.apple.com/us/podcast/maya-talks/id123456'), 'podcast';
  assert not public.profile_social_url_ok('instagram', 'https://evil.example/maya.talks'), 'an Instagram link only goes to Instagram';
  assert not public.profile_social_url_ok('instagram', 'https://www.instagram.com.evil.example/maya'), 'look-alike host refused';
  assert not public.profile_social_url_ok('instagram', 'https://www.instagram.com/maya/../x'), 'extra path refused';
  assert not public.profile_social_url_ok('x', 'https://x.com/maya?ref=1'), 'query refused';
  assert not public.profile_social_url_ok('myspace', 'https://myspace.com/maya'), 'unknown place refused';
end $$;

select pg_temp.as_user('1f000000-0000-0000-0000-000000000001');
set role authenticated;
update public.profiles set website = 'https://mayatalks.com',
  socials = '{"instagram": "https://www.instagram.com/maya.talks", "podcast": "https://open.spotify.com/show/abc123"}'
  where id = '1f000000-0000-0000-0000-000000000001';
do $$ begin
  assert pg_temp.refused($q$website = 'javascript:alert(1)'$q$), 'javascript: website refused';
  assert pg_temp.refused($q$website = 'http://mayatalks.com'$q$), 'http website refused';
  assert pg_temp.refused($q$website = ''$q$), 'empty website refused (null means none)';
  assert pg_temp.refused($q$socials = '{"instagram": "https://evil.example/x"}'$q$), 'wrong site refused';
  assert pg_temp.refused($q$socials = '{"instagram": "javascript:alert(1)"}'$q$), 'javascript: social refused';
  assert pg_temp.refused($q$socials = '{"myspace": "https://myspace.com/maya"}'$q$), 'unknown place refused';
  assert pg_temp.refused($q$socials = '{"instagram": {"url": "https://www.instagram.com/maya"}}'$q$), 'nested value refused';
  assert pg_temp.refused($q$socials = '{"instagram": 5}'$q$), 'number refused';
  assert pg_temp.refused($q$socials = '["https://www.instagram.com/maya"]'$q$), 'array refused';
  assert pg_temp.refused($q$socials = '"https://www.instagram.com/maya"'$q$), 'bare string refused';
  assert pg_temp.refused($q$socials = null$q$), 'null socials refused';
  assert pg_temp.refused($q$socials = '{"instagram": "https://www.instagram.com/a", "tiktok": "https://www.tiktok.com/@ab",
    "youtube": "https://www.youtube.com/@abc", "facebook": "https://www.facebook.com/abc", "x": "https://x.com/a",
    "threads": "https://www.threads.com/@a", "linkedin": "https://www.linkedin.com/in/a"}'$q$), 'seven socials refused';
  -- reads go through get_profile: the columns aren't selectable over the REST API
  assert pg_temp.rejected('select website from public.profiles limit 1'), 'website column not selectable';
  assert pg_temp.rejected('select socials from public.profiles limit 1'), 'socials column not selectable';
end $$;
-- six is fine
update public.profiles set socials = '{"instagram": "https://www.instagram.com/a", "tiktok": "https://www.tiktok.com/@ab",
    "youtube": "https://www.youtube.com/@abc", "facebook": "https://www.facebook.com/abc", "x": "https://x.com/a",
    "threads": "https://www.threads.com/@a"}' where id = '1f000000-0000-0000-0000-000000000001';
update public.profiles set socials = '{"instagram": "https://www.instagram.com/maya.talks", "podcast": "https://open.spotify.com/show/abc123"}'
  where id = '1f000000-0000-0000-0000-000000000001';
-- RLS: someone else's profile isn't touched (0 rows)
update public.profiles set website = 'https://spam.example' where id = '1f000000-0000-0000-0000-000000000002';
reset role;

do $$
declare p jsonb;
begin
  assert (select website from public.profiles where id = '1f000000-0000-0000-0000-000000000002') is null, 'other profile untouched';
  assert (select count(*) from public.jobs where type = 'moderate_profile' and payload->>'profile_id' = '1f000000-0000-0000-0000-000000000001'
    and (payload->>'links')::boolean) = 3, 'each link change queues screening, flagged as links';
  -- anyone can see them on the profile
  perform set_config('request.jwt.claims', '{"role":"anon"}', false);
  p := public.get_profile((select handle::text from public.profiles where id = '1f000000-0000-0000-0000-000000000001'));
  assert p->>'website' = 'https://mayatalks.com', 'get_profile carries the website: ' || p::text;
  assert p->'socials'->>'instagram' = 'https://www.instagram.com/maya.talks' and p->'socials'->>'podcast' = 'https://open.spotify.com/show/abc123',
    'get_profile carries the socials';
  p := public.get_profile((select handle::text from public.profiles where id = '1f000000-0000-0000-0000-000000000002'));
  assert p->'website' = 'null'::jsonb and p->'socials' = '{}'::jsonb, 'no links: null and {}';
end $$;

-- signed out: no edits
set role anon;
do $$ begin
  assert pg_temp.refused($q$website = 'https://spam.example'$q$), 'anon can''t edit';
end $$;
reset role;

-- a bio-only change isn't flagged as links; removing links queues nothing
delete from public.jobs where type = 'moderate_profile';
select pg_temp.as_user('1f000000-0000-0000-0000-000000000001');
set role authenticated;
update public.profiles set bio = 'Mom of three.' where id = '1f000000-0000-0000-0000-000000000001';
reset role;
do $$ begin
  assert (select count(*) from public.jobs where type = 'moderate_profile' and payload ? 'links') = 0, 'bio change: no links flag';
  assert (select count(*) from public.jobs where type = 'moderate_profile') = 1, 'bio change still screened';
end $$;

-- a moderator sees the links on the reported profile and in the person's file, and clears them
select pg_temp.as_user('1f000000-0000-0000-0000-000000000003');
do $$
declare u jsonb;
begin
  assert public.mod_target_json('profile', '1f000000-0000-0000-0000-000000000001')->>'website' = 'https://mayatalks.com', 'mod target shows website';
  u := public.mod_user('1f000000-0000-0000-0000-000000000001');
  assert u->'profile'->'socials'->>'instagram' = 'https://www.instagram.com/maya.talks', 'mod_user shows socials: ' || u::text;
  perform public.mod_act('clear_profile', 'profile', '1f000000-0000-0000-0000-000000000001', 'spam links');
  assert (select website is null and socials = '{}'::jsonb and bio is null from public.profiles where id = '1f000000-0000-0000-0000-000000000001'),
    'clear_profile removes the links with the bio';
end $$;

-- the data export has them
select pg_temp.as_user('1f000000-0000-0000-0000-000000000001');
set role authenticated;
update public.profiles set website = 'https://mayatalks.com' where id = '1f000000-0000-0000-0000-000000000001';
reset role;
delete from public.jobs where type = 'moderate_profile';
select pg_temp.as_user('1f000000-0000-0000-0000-000000000001');
set role authenticated;
update public.profiles set website = null, socials = '{}' where id = '1f000000-0000-0000-0000-000000000001';
reset role;
do $$ begin
  assert (select count(*) from public.jobs where type = 'moderate_profile') = 0, 'removing links queues nothing';
end $$;
select pg_temp.as_user('1f000000-0000-0000-0000-000000000001');
update public.profiles set website = 'https://mayatalks.com' where id = '1f000000-0000-0000-0000-000000000001';
do $$ begin
  assert public.export_my_data()->'profile'->>'website' = 'https://mayatalks.com', 'export includes the website';
  assert public.export_my_data()->'profile'->'socials' = '{}'::jsonb, 'export includes socials';
end $$;

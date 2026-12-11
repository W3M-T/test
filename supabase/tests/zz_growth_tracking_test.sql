-- Growth tracking (20261220000001): visits and sign-up sources.
insert into auth.users (id, email, raw_user_meta_data)
values ('71000000-0000-0000-0000-000000000001', 'newbie@example.com', '{"handle":"newbie"}'),
       ('71000000-0000-0000-0000-000000000002', 'oldie@example.com', '{"handle":"oldie"}');
update public.profiles set created_at = now() - interval '10 days' where id = '71000000-0000-0000-0000-000000000002';

-- A signed-out visitor can record a visit; values are cleaned, our own domain is not a source.
select set_config('request.jwt.claims', '{"role":"anon"}', false);
set role anon;
select public.record_visit('/for/dads', 'Google.com', 'Reddit', 'Social', 'Launch');
select public.record_visit('/listen', 'www.poddn.com');
select public.record_visit('not-a-path', 'google.com');
select public.record_visit('/x', 'bad host!');
do $$ begin
  begin
    perform public.claim_signup_source('web', '/', 'google.com');
    assert false, 'anon can claim a source';
  exception when insufficient_privilege then null;
  end;
  begin
    perform count(*) from public.site_visits;
    assert false, 'anon can read visits';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

do $$
declare r record;
begin
  assert (select count(*) from public.site_visits) = 3, 'three valid visits kept';
  select * into r from public.site_visits where path = '/for/dads';
  assert r.referrer_host = 'google.com' and r.utm_source = 'reddit' and r.utm_campaign = 'launch' and not r.signed_in, 'visit cleaned';
  assert (select referrer_host from public.site_visits where path = '/listen') is null, 'own domain dropped';
  assert (select referrer_host from public.site_visits where path = '/x') is null, 'junk host dropped';
end $$;

-- A new account claims its source once; an old account can't.
select set_config('request.jwt.claims', json_build_object('sub', '71000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, false);
set role authenticated;
do $$ begin
  assert public.claim_signup_source('web', '/what-is-poddn', 'ChatGPT.com', null, null, null, now() - interval '2 days'), 'first claim';
  assert not public.claim_signup_source('web', '/', 'bing.com'), 'second claim ignored';
end $$;
select public.record_visit('/listen');
reset role;
select set_config('request.jwt.claims', json_build_object('sub', '71000000-0000-0000-0000-000000000002', 'role', 'authenticated')::text, false);
set role authenticated;
do $$ begin
  assert not public.claim_signup_source('web', '/', 'google.com'), 'old account cannot claim';
end $$;
reset role;

do $$
declare r record;
begin
  select * into r from public.signup_sources where user_id = '71000000-0000-0000-0000-000000000001';
  assert r.referrer_host = 'chatgpt.com' and r.landing_path = '/what-is-poddn' and r.platform = 'web' and r.first_seen_at is not null, 'source saved';
  assert not exists (select 1 from public.signup_sources where user_id = '71000000-0000-0000-0000-000000000002'), 'old account has none';
  assert (select signed_in from public.site_visits where path = '/listen' order by id desc limit 1), 'signed-in visit marked';
end $$;
select set_config('request.jwt.claims', '', false);

-- WWTB join: on wwtb.poddn.com a teammate creates their Poddn account with their team code, email
-- and password. The code the admin sent them stands in for the emailed confirmation code, so the
-- account is created already confirmed and linked to their roster row in one step
-- (POST /api/wwtb/join). Everyone else still signs up on poddn.com with the emailed code.
-- Both functions are for the service role (the server route) only.

alter table public.auth_attempts drop constraint auth_attempts_kind_check;
alter table public.auth_attempts add constraint auth_attempts_kind_check
  check (kind in ('signup', 'recovery', 'login', 'wwtb_join'));

-- The roster name a code was made for, or null if it isn't a live code. Doesn't use it up.
create or replace function wwtb.peek_code(p_code text) returns text
language sql stable set search_path = '' as $$
  select display_name from wwtb.members
  where invite_hash = wwtb.code_hash(wwtb.normalize_code(p_code)) and active and user_id is null
$$;

create or replace function public.wwtb_peek_code(p_code text) returns text
language sql stable security definer set search_path = '' as $$ select wwtb.peek_code(p_code) $$;

-- Links a just-created account to the code's roster row (uses the code up).
create or replace function public.wwtb_join_redeem(p_uid uuid, p_code text) returns jsonb
language sql security definer set search_path = '' as $$ select wwtb.redeem_code(p_uid, p_code, now()) $$;

revoke execute on all functions in schema wwtb from public, anon, authenticated;
revoke execute on function public.wwtb_peek_code(text) from public, anon, authenticated;
revoke execute on function public.wwtb_join_redeem(uuid, text) from public, anon, authenticated;
grant execute on function public.wwtb_peek_code(text) to service_role;
grant execute on function public.wwtb_join_redeem(uuid, text) to service_role;

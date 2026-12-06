-- WWTB team codes: the admin creates a one-time code for a roster row and sends it (or the link
-- https://wwtb.poddn.com/?code=...) to that person. They sign in or sign up with any Poddn account
-- on wwtb.poddn.com, the code is redeemed, and that account is linked to the row.
--
-- * Only a SHA-256 fingerprint of the code is stored. The plain code is returned once, to the admin.
-- * A code works once and only for an unlinked, active row; creating a new one replaces the old one,
--   and linking the row any other way clears it.
-- * Wrong codes are limited to 10 tries per account per hour.

alter table wwtb.members add column invite_hash text unique, add column invite_created_at timestamptz;

create table wwtb.redeem_attempts (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  at timestamptz not null,
  ok boolean not null
);
create index wwtb_redeem_attempts_user_idx on wwtb.redeem_attempts (user_id, at);
alter table wwtb.redeem_attempts enable row level security;
revoke all on wwtb.redeem_attempts from public, anon, authenticated;

-- Crockford base32 without I, L, O or U. 8 characters (40 bits), shown as XXXX-XXXX.
create or replace function wwtb.new_code() returns text
language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  b bytea := uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid());
  s text := '';
begin
  for i in 0..7 loop
    -- 256 is a multiple of 32, so every character is equally likely.
    s := s || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
  end loop;
  return left(s, 4) || '-' || right(s, 4);
end $$;

-- Case, spaces and dashes don't matter; I and L read as 1, O as 0. Null if it can't be a code.
create or replace function wwtb.normalize_code(p_code text) returns text
language sql immutable set search_path = '' as $$
  select case when x ~ '^[0-9A-HJKMNP-TV-Z]{8}$' then x end
  from (select translate(upper(regexp_replace(coalesce(p_code, ''), '[\s-]', '', 'g')), 'ILO', '110') as x) n
$$;

create or replace function wwtb.code_hash(p_normalized text) returns text
language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to('wwtb-team-code:' || p_normalized, 'UTF8')), 'hex')
$$;

-- Admin: a new code for an unlinked roster row. Returned once; only the fingerprint is kept.
create or replace function wwtb.admin_create_code(p_uid uuid, p_id integer, p_now timestamptz) returns text
language plpgsql set search_path = '' as $$
declare v_label text; m wwtb.members; v_code text;
begin
  v_label := wwtb.require_admin(p_uid);
  select * into m from wwtb.members where id = p_id for update;
  if m.id is null then perform wwtb.fail('Member not found.'); end if;
  if not m.active then perform wwtb.fail('Reactivate this member first.'); end if;
  if m.user_id is not null then perform wwtb.fail(m.display_name || ' is already linked to an account.'); end if;
  loop
    v_code := wwtb.new_code();
    exit when not exists (select 1 from wwtb.members where invite_hash = wwtb.code_hash(wwtb.normalize_code(v_code)));
  end loop;
  update wwtb.members set invite_hash = wwtb.code_hash(wwtb.normalize_code(v_code)), invite_created_at = p_now where id = p_id;
  perform wwtb.log(p_now, (select id from wwtb.members where user_id = p_uid), v_label, 'code_created', null, null,
    case when m.invite_hash is null then 'Created a team code for ' else 'Replaced the team code for ' end || m.display_name);
  return v_code;
end $$;

-- A signed-in Poddn account redeems a code: it is linked to that roster row. Returns
-- {ok, name} or {ok:false, error}; errors are returned (not raised) so the attempt is recorded.
create or replace function wwtb.redeem_code(p_uid uuid, p_code text, p_now timestamptz) returns jsonb
language plpgsql set search_path = '' as $$
declare v_norm text := wwtb.normalize_code(p_code); m wwtb.members; v_mine wwtb.members;
begin
  if p_uid is null then return jsonb_build_object('ok', false, 'error', 'Sign in first.'); end if;
  select * into v_mine from wwtb.members where user_id = p_uid;
  if v_mine.id is not null and v_mine.active then return jsonb_build_object('ok', true, 'name', v_mine.display_name); end if;
  if v_mine.id is not null then
    return jsonb_build_object('ok', false, 'error', 'This account is on the roster but switched off. Ask the admin.');
  end if;
  if (select count(*) from wwtb.redeem_attempts where user_id = p_uid and not ok and at > p_now - interval '1 hour') >= 10 then
    return jsonb_build_object('ok', false, 'error', 'Too many tries. Wait an hour, or ask the admin for a new code.');
  end if;
  if v_norm is not null then
    select * into m from wwtb.members where invite_hash = wwtb.code_hash(v_norm) and active and user_id is null for update;
  end if;
  if m.id is null then
    insert into wwtb.redeem_attempts (user_id, at, ok) values (p_uid, p_now, false);
    return jsonb_build_object('ok', false, 'error', 'That code doesn’t work. Check it, or ask the admin for a new one.');
  end if;
  update wwtb.members set user_id = p_uid, linked_at = p_now, invite_hash = null, invite_created_at = null where id = m.id;
  insert into wwtb.redeem_attempts (user_id, at, ok) values (p_uid, p_now, true);
  perform wwtb.log(p_now, m.id, m.display_name, 'code_redeemed', null, null, m.display_name || ' joined with their team code');
  return jsonb_build_object('ok', true, 'name', m.display_name);
end $$;

-- Linking a row by email / username, or unlinking it, also clears any outstanding code.
create or replace function wwtb.clear_code_on_link() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.user_id is distinct from old.user_id then
    new.invite_hash := null;
    new.invite_created_at := null;
  end if;
  return new;
end $$;
create trigger wwtb_members_clear_code before update of user_id on wwtb.members
  for each row execute function wwtb.clear_code_on_link();

-- The roster now says whether a code is waiting to be used.
create or replace function wwtb.admin_roster(p_uid uuid) returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  perform wwtb.require_admin(p_uid);
  return (select coalesce(jsonb_agg(jsonb_build_object(
      'id', m.id, 'name', m.display_name, 'note', m.note, 'hue', m.hue, 'active', m.active, 'linked_at', m.linked_at,
      'linked', m.user_id is not null, 'email', u.email, 'handle', p.handle::text,
      'is_admin', coalesce(public.is_admin(m.user_id), false), 'is_me', m.user_id = p_uid,
      'code_pending', m.invite_hash is not null, 'code_created_at', m.invite_created_at)
    order by (m.user_id = p_uid) desc nulls last, m.active desc, m.id), '[]'::jsonb)
    from wwtb.members m left join auth.users u on u.id = m.user_id left join public.profiles p on p.id = m.user_id);
end $$;

create or replace function public.wwtb_admin_create_code(p_id integer) returns text
language sql security definer set search_path = '' as $$ select wwtb.admin_create_code(auth.uid(), p_id, now()) $$;
create or replace function public.wwtb_redeem_code(p_code text) returns jsonb
language sql security definer set search_path = '' as $$ select wwtb.redeem_code(auth.uid(), p_code, now()) $$;

revoke execute on all functions in schema wwtb from public, anon, authenticated;
revoke execute on function public.wwtb_admin_create_code(integer) from public, anon, service_role;
revoke execute on function public.wwtb_redeem_code(text) from public, anon, service_role;
grant execute on function public.wwtb_admin_create_code(integer) to authenticated;
grant execute on function public.wwtb_redeem_code(text) to authenticated;

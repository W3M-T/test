-- WWTB: "Continue with Google" on the WWTB sign-in card asks the server whether a Poddn account
-- already has that Google email (POST /api/auth/wwtb-join {step: 'google'}). It gets its own
-- throttle kind so Google sign-ins on a shared network don't use up the team-code join limit.
alter table public.auth_attempts drop constraint auth_attempts_kind_check;
alter table public.auth_attempts add constraint auth_attempts_kind_check
  check (kind in ('signup', 'recovery', 'login', 'wwtb_join', 'wwtb_google'));

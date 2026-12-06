-- admin_status was the one admin helper without a fixed search_path (security advisor: function_search_path_mutable).
-- It only calls now(); pinning it matches every other admin function. Still not callable by API roles.
alter function public.admin_status(timestamptz, timestamptz, timestamptz, timestamptz) set search_path = public;

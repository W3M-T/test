-- Pin wwtb.fail's search_path (security advisor warning). It only raises an error, so behavior is
-- unchanged. Applied live.
alter function wwtb.fail(text) set search_path = '';

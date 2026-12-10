-- WWTB chat link thumbnails (20261219000001): saved from oEmbed, https only, dropped when the link
-- changes or the preview is asked for again. Own member and message, rolled back.
begin;
insert into auth.users (id, email, email_confirmed_at) values ('c8c00000-0000-0000-0000-000000000001', 'li@example.com', now());
insert into wwtb.members (display_name, hue, user_id, linked_at) values ('Li', 50, 'c8c00000-0000-0000-0000-000000000001', now());

do $$
declare u uuid := 'c8c00000-0000-0000-0000-000000000001'; v jsonb; mid bigint; url text := 'https://youtube.com/shorts/V76gmOQr3NY?is=x';
begin
  v := wwtb.chat_send(u, url, null, null, null, now());
  mid := (v ->> 'id')::bigint;
  assert v -> 'link' ? 'image' and v -> 'link' ->> 'image' is null, 'image key, empty while pending';
  -- A video with only a title and thumbnail is a good preview.
  assert public.wwtb_worker_chat_link_done(mid, url, 'Things you didn’t know', 'Conciousmb', 'YouTube', 'https://i.ytimg.com/vi/V76gmOQr3NY/hqdefault.jpg');
  v := wwtb.chat_json((select x from wwtb.messages x where x.id = mid));
  assert v -> 'link' ->> 'image' = 'https://i.ytimg.com/vi/V76gmOQr3NY/hqdefault.jpg' and v -> 'link' ->> 'status' = 'ready', 'thumbnail saved';
  -- Asking again (pending) drops it.
  update wwtb.messages set link_status = 'pending' where messages.id = mid;
  assert (select link_image from wwtb.messages where messages.id = mid) is null, 'requeue clears thumbnail';
  -- Non-https thumbnails are not kept; an image alone still counts as a preview.
  assert public.wwtb_worker_chat_link_done(mid, url, '', '', 'YouTube', 'http://insecure.example/x.jpg');
  assert (select link_image is null and link_status = 'failed' from wwtb.messages where messages.id = mid), 'http image dropped';
  update wwtb.messages set link_status = 'pending' where messages.id = mid;
  assert public.wwtb_worker_chat_link_done(mid, url, '', '', 'YouTube', 'https://i.ytimg.com/x.jpg');
  assert (select link_status from wwtb.messages where messages.id = mid) = 'ready', 'image alone is enough';
  -- The old 5-argument call still works.
  update wwtb.messages set link_status = 'pending' where messages.id = mid;
  assert public.wwtb_worker_chat_link_done(mid, url, 'T', '', 'YouTube');
  assert not has_function_privilege('authenticated', 'public.wwtb_worker_chat_link_done(bigint, text, text, text, text, text)', 'execute'), 'worker only';
end $$;
rollback;

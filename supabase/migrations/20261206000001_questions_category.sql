-- Fourth category: Questions (asking other parents), next to Venting, Tips and Wins.
insert into public.topics (slug, name, hue, sort) values ('questions', 'Questions', 265, 4)
on conflict (slug) do update set name = excluded.name, hue = excluded.hue, sort = excluded.sort;

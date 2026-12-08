-- Fifth category: Funny (the moments in family life that cracked you up), next to Venting, Tips,
-- Wins and Questions.
insert into public.topics (slug, name, hue, sort) values ('funny', 'Funny', 95, 5)
on conflict (slug) do update set name = excluded.name, hue = excluded.hue, sort = excluded.sort;

-- Poddn welcomes every kind of parent: grandparents, step-parents, single parents, foster and
-- adoptive parents and guardians get their own tags, next to the age tags (sorted with them, so
-- they're offered first at signup and in the recorder).
insert into public.tags (slug, name, sort) values
  ('grandparents', 'Grandparents', 6),
  ('stepparents', 'Step-parents', 7),
  ('singleparents', 'Single parents', 8),
  ('foster', 'Foster', 9),
  ('adoption', 'Adoption', 10),
  ('guardians', 'Guardians', 11)
on conflict (slug) do update set name = excluded.name, sort = excluded.sort;

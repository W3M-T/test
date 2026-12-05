-- Only Venting, Tips and Wins are categories now; the 20 general topics live on as tags
-- (public.tags, added in 20261205000004). Applied after the worker and apps switched over.
-- A pod that still had an old topic as its category keeps it as a tag (when there's room).
update public.blurbs
set tags = case when cardinality(tags) < 5 and not (topic = any (tags)) then tags || topic else tags end,
    topic = null
where topic is not null and topic not in ('venting', 'tips', 'wins');

delete from public.topics where slug not in ('venting', 'tips', 'wins');

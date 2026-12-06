# Runbooks

Short, do-this-now procedures for running Poddn. Pair with `docs/SAFETY_API.md` (what the
functions do) and `docs/DEPLOY.md` (where things live). All SQL below runs in the Supabase SQL
editor (it runs as `postgres`, which bypasses RLS — be careful).

**Contacts to fill in before launch:** on-call engineer · moderation lead · legal contact ·
`safety@poddn.com` and `support@poddn.com` inbox owners.

---

## 1. Moderation queue (daily, 24-hour SLA)

**Who:** anyone with `profiles.role = 'moderator'` (or `admin`).
Grant / revoke:
```sql
update profiles set role = 'moderator' where handle = 'their.handle';
update profiles set role = 'user' where handle = 'their.handle';
```

**Where:** the moderator console on the web app (`/mod`), which calls `mod_queue()`,
`mod_held()`, `mod_act()`, `mod_user()` and `mod_log()`.

**Every shift:**
1. Work **Reports** top to bottom. Urgent reasons (`child_safety`, `self_harm`, `violence`) are
   pinned to the top — handle them first (sections 2–3).
2. Work **Held for review**: blurbs the pipeline wouldn't publish on its own (`held_reason`:
   `flagged`, `moderation_unavailable`, `moderation_error`, `over_budget`, `no_transcript`).
   Listen, then **Approve** (publishes) or **Remove**.
3. Actions: `dismiss` (no violation) · `remove` (blurb → private quarantine; comment → hidden) ·
   `restore` · `approve` · `warn` · `suspend` (default 7 days) · `ban` · `unsuspend` ·
   `clear_profile`. Always add a short reason — the user sees it in their notification.
4. Strikes accumulate automatically (remove / warn / suspend / clear_profile). Guideline:
   3 strikes in 90 days → 7-day suspension; another after reinstatement → ban.

**SLA check (run daily):**
```sql
select count(*) filter (where created_at < now() - interval '24 hours') as overdue,
       count(*) as open
from reports where status = 'open';
select count(*) as held_over_24h from blurbs where status = 'held' and created_at < now() - interval '24 hours';
```
If `overdue > 0`, escalate to the moderation lead.

**Anonymous posts:** moderators always see the real author (`mod_queue().author`). Never reveal
it to users or other parties except under section 9.

---

## 2. Child safety (CSAM, grooming, sexualisation of minors)

1. **Do not delete.** Use `remove` — this moves the audio to the private `quarantine` bucket
   and keeps the row, transcript and reports as evidence. Do not download or share the file
   beyond what the report requires.
2. `ban` the account (hides all their content, revokes device tokens, removes follows).
3. Report to NCMEC via the **CyberTipline** (report.cybertip.org) within 24 hours, including
   the blurb id, author id, timestamps and transcript. US providers are legally required to
   report apparent CSAM. Record the CyberTipline report number in the `mod_act` reason.
4. **Legal hold:** add the blurb and author ids to the legal-hold list (below) so no deletion
   job purges them:
   ```sql
   -- Block account deletion while on hold
   update profiles set deleted_at = null where id = '<author-id>';
   delete from jobs where type = 'delete_account' and payload ->> 'user_id' = '<author-id>' and status = 'queued';
   ```
   Keep evidence for at least 90 days (longer if law enforcement asks).
5. Tell the moderation lead and legal contact the same day.

## 3. Self-harm and suicide

- If someone appears to be **at immediate risk**, the reporting moderator contacts local
  emergency services where location is known, and the moderation lead.
- Content that **instructs or encourages** self-harm → `remove`. Someone **talking about their
  own struggles** is not a violation — leave it up (or `dismiss`) and send support resources
  (e.g. in the US, call or text **988**; elsewhere findahelpline.com) by email via support.
- Never `ban` someone for disclosing their own crisis.

---

## 4. Takedown and restore

- **Remove a published blurb:** `mod_act('remove', 'blurb', id, reason)`. A `quarantine_audio`
  job moves the file out of the public bucket within seconds. The public CDN may keep a cached
  copy for up to 24 h (`AUDIO_CACHE_SECONDS`); with Supabase Smart CDN, deletion invalidates
  sooner. For urgent cases, also purge the CDN cache for `audio/blurbs/<id>.m4a`.
- **Restore:** `mod_act('restore', 'blurb', id)` → the blurb becomes `held` and a
  `publish_audio` job republishes it. Author deletions (`removed_reason = 'author'`) can't be
  restored.
- **Comments:** `remove` hides, `restore` unhides.
- **Profiles:** `clear_profile` wipes bio, display name and avatar.

## 5. Suspensions, bans and appeals

- Suspended users can still sign in and listen but can't post, comment, like, follow or
  report. Banned users' content disappears everywhere.
- **Appeals** arrive at `safety@poddn.com` (every moderation notice says so). A different
  moderator than the original reviews it within 7 days using `mod_user(<id>)` (shows the
  account's content, reports and action history). Reverse with `restore` / `unsuspend`;
  record the outcome in the action reason.

---

## 6. Queue stalled / jobs failing

Symptoms: blurbs stuck in "Processing…", `/health` shows `last_poll_error`, Sentry alerts.

```sql
-- Backlog and failures by type
select type, status, count(*), min(created_at) from jobs
where status in ('queued', 'running', 'failed') group by 1, 2 order by 1, 2;
-- Most recent errors
select id, type, attempts, last_error, updated_at from jobs where status = 'failed' order by updated_at desc limit 20;
```
1. Check the Railway service: is it running? `GET /health` → `jobs.last_poll_error`.
2. `last_poll_error` mentions auth/401 → rotate keys (section 8). Mentions `fetch failed` →
   Supabase outage or wrong `SUPABASE_URL`.
3. Jobs `running` for > 10 minutes are reclaimed automatically by `claim_job()`.
4. Retry failed jobs after fixing the cause:
   ```sql
   update jobs set status = 'queued', attempts = 0, run_after = now(), last_error = null
   where status = 'failed' and type = 'process_audio' and updated_at > now() - interval '1 day';
   update blurbs set status = 'processing', processing_error = null
   where id in (select blurb_id from jobs where status = 'queued' and type = 'process_audio') and status = 'failed';
   ```
5. Scale: raise `WORKER_CONCURRENCY` (new pods) or `RENDER_CONCURRENCY` (share videos), or add Railway replicas — jobs never double-process, and
   scoring/push are leader-only.

## 7. AI cost spike

```sql
select day, provider, kind, calls, round(units, 1) as units, round(cost_usd, 2) as usd
from ai_usage where day > current_date - 7 order by day desc, usd desc;
```
- When `AI_DAILY_BUDGET_USD` is reached the worker stops paid calls and **holds** new blurbs
  (users see "being reviewed"). Decide: raise the cap in Railway variables, or work the held
  queue manually.
- Unexpected volume → look for abuse: top posters today
  (`select author_id, count(*) from blurbs where created_at > now() - interval '1 day' group by 1 order by 2 desc limit 20;`)
  and suspend/ban as needed. Per-user posting is already capped at 30/hour.
- Also set a hard spend limit in the OpenAI console as a backstop.

## 8. Key rotation

| Secret | Rotate in | Then update |
| --- | --- | --- |
| Supabase service role key | Supabase → Project Settings → API | Railway (worker), Vercel (`SUPABASE_SERVICE_ROLE_KEY`) |
| Supabase anon key | same | Vercel `NEXT_PUBLIC_SUPABASE_ANON_KEY`, EAS env `EXPO_PUBLIC_SUPABASE_ANON_KEY` (+ OTA update) |
| OpenAI key | OpenAI console | Railway (shared variable `OPENAI_API_KEY`) |
| Expo access token | expo.dev | Railway `EXPO_ACCESS_TOKEN` |
| Sentry DSN | sentry.io | Railway, Vercel, EAS |

Rotate immediately if a key may have leaked; redeploy each service and confirm `/health`.
Device tokens can be revoked in bulk: `update device_tokens set revoked_at = now() where revoked_at is null;`

## 9. Law-enforcement and legal requests

Route to the legal contact. Do not disclose anything (including the author of an anonymous post)
without a valid legal process reviewed by counsel, except emergencies involving imminent risk
to life. Log every disclosure.

## 10. Restore from backup

1. Supabase → Database → Backups: pick the point in time (PITR on paid plans) before the incident.
2. Prefer restoring into a **new project** and copying the needed rows back, rather than
   overwriting production.
3. Storage objects are not in database backups — the `audio/`, `quarantine/` and `uploads/`
   buckets need their own backup plan (e.g. a nightly sync to another bucket).
4. After a restore: re-run `npm run test:db` against a staging copy, check `/health`, and
   re-queue any `process_audio` jobs created after the restore point.

## 11. Account deletion and data export requests (30-day SLA)

- **In app:** Settings → Account → Delete account calls `delete_my_account()`: content is
  hidden immediately and a `delete_account` job purges storage and the auth user (normally
  within minutes). Export: `export_my_data()` returns a JSON file in the app.
- **By email** (people without access): verify the requester controls the account email (send
  a sign-in code), then as `postgres`:
  ```sql
  update profiles set deleted_at = now() where handle = '<handle>';
  update blurbs set author_hidden = true where author_id = (select id from profiles where handle = '<handle>');
  insert into jobs (type, payload) select 'delete_account', jsonb_build_object('user_id', id) from profiles where handle = '<handle>';
  ```
  Reply within 30 days confirming completion. Check section 2's legal hold first.
- Confirm completion: `select count(*) from auth.users where id = '<id>';` → 0.

## 12. Incident communications

1. Declare an incident in the team channel: what's broken, who's on it.
2. User-visible outage > 30 minutes → post a status update (status page / social), then every
   hour until resolved.
3. Data exposure or security incident → legal contact immediately; regulators/users may need
   notification within 72 hours (GDPR) — counsel decides.
4. Within 5 working days: a short written post-mortem (timeline, cause, fixes, owners).

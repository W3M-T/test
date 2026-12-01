# Safety, integrity & account-lifecycle API (Phase 0)

The database contract behind `docs/OPERATIONAL_SCOPE.md` Phase 0 (WP-0.2 – WP-0.5, WP-0.7).
Types live in `packages/core/src/safety.ts` and `types.ts`. Implemented in
`supabase/migrations/20261203000001_safety.sql` (enum values + schema) and
`20261203000002_safety_functions.sql` (functions, triggers, grants — split so the new enum values
are committed before use); tested in `supabase/tests/safety_test.sql`. Consumed by `apps/mobile`,
`apps/web` and `services/worker`. Operating procedures: `docs/RUNBOOKS.md`.

## Schema changes

| Change | Why |
| --- | --- |
| `blurb_status` gains **`held`** (awaiting human review; never public) | moderation fails closed |
| `notification_type` gains **`moderation`**; `notifications.message text` | tell users what happened |
| `profiles.role` (`user`/`moderator`/`admin`, not client-writable), `suspended_until`, `banned_at`, `strikes`, `deleted_at` | enforcement |
| `user_private(user_id pk, birthdate date, age_confirmed_at)` — no client access | age gate without exposing DOB |
| `comments.hidden_at`, `hidden_reason` | comment moderation |
| `reports` gains `target_type` (`blurb`/`comment`/`profile`), `target_id`, `resolved_at`, `resolved_by`, `action`; reasons = `REPORT_REASONS`; unique open report per (reporter, target) | reporting everything |
| `anon_blocks(id, blocker_id, author_id, source_blurb_id, created_at)` — no client access | block an anonymous author without unmasking them |
| `mod_actions` audit log (moderator_id null = automated) | accountability |
| `rate_events(user_id, action, created_at)` + `rate_limit(action, limit, window)` | abuse limits |
| `push_tokens` keyed by **token** (one owner per device) | B1 |
| `analytics_events(id, user_id, name, props, created_at)` + `metrics_daily` view (service role) | north-star metrics |
| `ai_usage(day, provider, kind, units, cost_usd)` | spend caps |
| private storage bucket **`quarantine`** | removed/held audio is never public |
| `blurbs.audio_bucket` (`audio`/`quarantine`), `held_reason`, `author_hidden` (banned/deleting author), `anon_play_count` | where the file lives, why it's held, ban/delete hiding, unranked plays |
| `profiles.pre_onboarding_handle_changes`, `suspension_reason` | B5 cap; `'age'` marks an under-13 account |
| `mod_actions.subject_id`, `reports.profile_id` | the account an action/report concerns |
| clients can no longer write `profiles.onboarded_at`; `avatar_url` must point at `…/storage/v1/object/public/avatars/<own uid>/<file>` (pin the host in production with `alter database postgres set app.settings.storage_host = '<ref>.supabase.co'`) | B4, B7 |

## Behaviour changes

- **Listens/shares (B6):** `record_listen` / `record_share` from the `anon` role are accepted but
  **never touch ranked counters** (they only bump `blurbs.anon_play_count`). Ranked counters move
  only for signed-in users and for service-role calls that pass a resolved `p_user_id`. Signed-in
  listens are also plausibility-checked: total `listened_ms` reported by one user in any 10-minute
  window can't exceed ~2.2× wall-clock time.
- **Rate limits** (per user, raise `53400` with a friendly message): comments 20/10 min, follows
  120/hour, likes 300/hour, reports 30/day, `check_handle` 60/10 min, blurbs 30/hour (existing),
  anonymous blurbs `ANON_DAILY_LIMIT`/day.
- **Anonymous posting** requires `age >= ANON_MIN_AGE` and account age ≥ `ANON_MIN_ACCOUNT_DAYS`.
- **Suspended/banned users** can't create blurbs, comments, likes, follows or reports; banned users'
  content disappears from every read RPC.
- **Usernames (B4/B5):** handle changes before onboarding are capped (5) and create **no** history /
  hold; history + 30-day hold + 90-day redirect apply only to post-onboarding changes, and the hold
  only blocks *other* users. `check_handle` requires sign-in (B9).
- **Removed parents (B3):** cards whose parent isn't viewable return
  `parent: { id, title: null, author_handle: null, unavailable: true }`.
- **Blocks (B8):** profile blocks never filter anonymous posts; anonymous blocks only filter that
  author's anonymous posts.
- **Moderation:** see worker below. Any removal of a ready blurb enqueues `quarantine_audio`;
  approving a held blurb enqueues `publish_audio` (the blurb stays `held` until the worker has
  moved the file and set it `ready`). `restore` of a moderator-removed blurb sets it `held` +
  `publish_audio`; author deletions can't be restored. `remove` on a profile = `clear_profile`.
- **Posting:** `create_blurb` is idempotent (same id + author ⇒ returns the id, no error) and now
  requires a completed age gate (`'Finish setting up your account first.'`). `update_blurb` can
  change caption/title only while the blurb is `processing` (published text was screened with
  the audio); topic any time.
- **Shares:** one counted share per person per blurb per hour.
- **Comments** are screened after posting (`moderate_comment`) and hidden on a flag. Unlike audio
  they stay up if no moderation provider is configured — reports are the backstop.
- **Comments, follows, likes, saves** run the status/rate guard in a `BEFORE INSERT` trigger, so
  the service-role device API is covered too.

## RPCs

### Everyone signed in
| Function | Returns | Notes |
| --- | --- | --- |
| `complete_onboarding(p_handle text, p_display_name text, p_topics text[], p_birthdate date)` | profile `jsonb` + `"ok": true` | sets `onboarded_at` server-side; unknown topics dropped; a confirmed birthdate can't be changed later. **Under 13: does not raise** — returns `{ "ok": false, "code": "underage", "error": "You need to be 13 or older to use Poddn." }` (raising would roll back the block), suspends the account (`suspension_reason = 'age'`) and hides it; retries keep returning `underage`. Bad date ⇒ `22023 'Enter a valid date of birth.'` |
| `check_handle(p_handle text)` | `HandleCheck` | authenticated-only (anon ⇒ permission denied), 60 per 10 min (`53400`) |
| `report_content(p_target_type text, p_target_id uuid, p_reason text, p_details text default null)` | `ReportResult` | dedupes per reporter+target; urgent reasons notify via `mod_actions`-visible queue ordering |
| `block_user(p_profile_id uuid)` / `block_anonymous_author(p_blurb_id uuid)` | void | |
| `get_blocked()` | `setof jsonb` (`BlockedEntry`) | |
| `unblock(p_kind text, p_id uuid)` | void | `p_kind` = `profile` / `anonymous` |
| `delete_my_account()` | void | hides everything immediately, signs the account out of posting, enqueues `delete_account` |
| `export_my_data()` | `jsonb` | profile, settings, blurbs (with audio URLs + transcripts), comments, likes, saves, follows, devices |
| `register_push_token(p_token text, p_platform text)` / `unregister_push_token(p_token text)` | void | B1 |
| `get_my_settings()` / `update_my_settings(p_patch jsonb)` | `jsonb` | includes `push` prefs (`PushCategory → boolean`, defaults `DEFAULT_PUSH_PREFS`) |
| `track_event(p_name text, p_props jsonb default '{}')` | void | name must be in `ANALYTICS_EVENTS` (else `22023`); over 600/hour per user events are silently dropped; props over 4 KB stored as `{}` |

### Moderators (`profiles.role in ('moderator','admin')`; everyone else gets `42501`)
| Function | Returns |
| --- | --- |
| `am_i_moderator()` | boolean (callable by anyone signed in) |
| `mod_queue(p_limit int default 50)` | `jsonb` array of `ModQueueItem` — open reports grouped by target, urgent first, then oldest |
| `mod_held(p_limit int default 50)` | `jsonb` array of `{ target_type: 'blurb', target_id, held_reason, created_at, author, target }` (same `author`/`target` shapes as `ModQueueItem`; `target.moderation` has the scores, `target.audio_bucket`/`audio_path` locate the file for a signed URL) |
| `mod_act(p_action text, p_target_type text, p_target_id uuid, p_reason text default null, p_days int default null)` | `jsonb { ok }` — performs `ModAction`, resolves open reports on the target, writes `mod_actions`, notifies the user (`moderation` notification with `message`) |
| `mod_user(p_profile_id uuid)` | `jsonb` — profile, role, strikes, suspension, recent blurbs/comments, reports against them, action history |
| `mod_log(p_limit int default 100)` | `jsonb` array of `ModLogEntry` |

### Service role (worker)
`claim_push_batch(p_limit int)` (SKIP LOCKED, marks `pushed_at`, respects prefs, returns
`[{notification_id, user_id, tokens[], type, message, actor_name, blurb_id, blurb_title}]`),
`refresh_blurb_scores()` (now guarded by an advisory lock; returns -1 if another run is active),
`record_ai_usage(p_provider, p_kind, p_units, p_cost_usd)`, `ai_spend_today()`,
`log_moderation_event(p_target_type, p_target_id, p_action, p_reason, p_details jsonb, p_message)`
(automated `auto_remove`/`auto_hold` audit row + `moderation` notification),
`account_storage_paths(p_user_id)` (`{ audio, uploads, avatars }` object paths) and
`finish_account_deletion(p_user_id)` (only for accounts marked by `delete_my_account()`).

### Errors clients should surface verbatim (`error.message` from PostgREST)
| SQLSTATE | When | Example message |
| --- | --- | --- |
| `42501` | account state / posting rules | `Finish setting up your account first.` · `Your account is suspended until Dec 4, 2026.` · `This account was suspended for breaking the community guidelines.` · `This account is being deleted.` · `You need to be 13 or older to use Poddn.` · `Anonymous posting is for people 18 and older.` · `Anonymous posting unlocks 3 days after you join.` · `Moderators only.` |
| `53400` | rate limits | `You’re doing that too fast. Try again in a little while.` · `You can post 3 anonymous blurbs a day.` |
| `23514` | usernames / avatars | handle problems from `check_handle` · `You can change your username once a week.` · `Too many username changes. Finish setting up your account first.` · `Profile photos must be uploaded through Poddn.` |
| `22023` | bad input | `Enter a valid date of birth.` · `Choose a reason for the report.` · `Captions and titles can’t be edited after a blurb is published.` · `You can’t block yourself.` |
| `P0002` | gone | `That content no longer exists.` · `That blurb no longer exists.` |
| `28000` | not signed in | `Sign in first.` |

## Worker jobs

| Job | Does |
| --- | --- |
| `process_audio` | transcribe (checkpointed on the row so retries don't pay twice — B10) → title/topic → moderate transcript + caption + title → **only if allowed** upload to public `audio/`; otherwise upload to private `quarantine/` and set `held` (`held_reason`: `flagged` / `moderation_unavailable` / `moderation_error` / `over_budget` / `no_transcript`) or `removed` (severe). Transcription/moderation errors retry; only the final attempt holds. |
| `moderate_comment` | screen new comments; hide on violation (`hidden_at`, notify author) |
| `moderate_profile` | screen display name + bio changes; clear + notify on violation |
| `quarantine_audio` / `publish_audio` | move audio between `audio/` and `quarantine/` |
| `delete_audio` | existing |
| `delete_account` | delete storage (uploads, avatars, audio, quarantine) then the auth user (cascades rows) |

Scoring and push run as **leader-only** loops (advisory lock / SKIP LOCKED — B11). AI calls check
`AI_DAILY_BUDGET_USD` (default 25, `0` = no cap); over budget ⇒ transcription and Claude titles are
skipped (no captions; heuristic title) and the blurb is `held`. Errors go to Sentry when
`SENTRY_DSN` is set.

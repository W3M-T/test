# Safety, integrity & account-lifecycle API (Phase 0)

The database contract behind `docs/OPERATIONAL_SCOPE.md` Phase 0 (WP-0.2 – WP-0.5, WP-0.7).
Types live in `packages/core/src/safety.ts` and `types.ts`. Implemented in
`supabase/migrations/20261203000001_safety.sql`; consumed by `apps/mobile`, `apps/web` and
`services/worker`.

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
| clients can no longer write `profiles.onboarded_at`; `avatar_url` must point at `…/storage/v1/object/public/avatars/<own uid>/…` | B4, B7 |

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
  approving a held blurb enqueues `publish_audio`.

## RPCs

### Everyone signed in
| Function | Returns | Notes |
| --- | --- | --- |
| `complete_onboarding(p_handle text, p_display_name text, p_topics text[], p_birthdate date)` | profile `jsonb` | sets `onboarded_at` server-side; rejects `age < MIN_AGE` with `"You need to be 13 or older to use Poddn."` (errcode `22023`) and marks the account blocked from posting |
| `check_handle(p_handle text)` | `HandleCheck` | now authenticated-only, rate limited |
| `report_content(p_target_type text, p_target_id uuid, p_reason text, p_details text default null)` | `ReportResult` | dedupes per reporter+target; urgent reasons notify via `mod_actions`-visible queue ordering |
| `block_user(p_profile_id uuid)` / `block_anonymous_author(p_blurb_id uuid)` | void | |
| `get_blocked()` | `setof jsonb` (`BlockedEntry`) | |
| `unblock(p_kind text, p_id uuid)` | void | `p_kind` = `profile` / `anonymous` |
| `delete_my_account()` | void | hides everything immediately, signs the account out of posting, enqueues `delete_account` |
| `export_my_data()` | `jsonb` | profile, settings, blurbs (with audio URLs + transcripts), comments, likes, saves, follows, devices |
| `register_push_token(p_token text, p_platform text)` / `unregister_push_token(p_token text)` | void | B1 |
| `get_my_settings()` / `update_my_settings(p_patch jsonb)` | `jsonb` | includes `push` prefs (`PushCategory → boolean`, defaults `DEFAULT_PUSH_PREFS`) |
| `track_event(p_name text, p_props jsonb default '{}')` | void | name must be in `ANALYTICS_EVENTS`; rate limited |

### Moderators (`profiles.role in ('moderator','admin')`; everyone else gets `42501`)
| Function | Returns |
| --- | --- |
| `am_i_moderator()` | boolean (callable by anyone signed in) |
| `mod_queue(p_limit int default 50)` | `jsonb` array of `ModQueueItem` — open reports grouped by target, urgent first, then oldest |
| `mod_held(p_limit int default 50)` | `jsonb` array of held blurbs with real author + moderation JSON |
| `mod_act(p_action text, p_target_type text, p_target_id uuid, p_reason text default null, p_days int default null)` | `jsonb { ok }` — performs `ModAction`, resolves open reports on the target, writes `mod_actions`, notifies the user (`moderation` notification with `message`) |
| `mod_user(p_profile_id uuid)` | `jsonb` — profile, role, strikes, suspension, recent blurbs/comments, reports against them, action history |
| `mod_log(p_limit int default 100)` | `jsonb` array of `ModLogEntry` |

### Service role (worker)
`claim_push_batch(p_limit int)` (SKIP LOCKED, marks `pushed_at`, respects prefs, returns
`[{notification_id, user_id, tokens[], type, message, actor_name, blurb_id, blurb_title}]`),
`refresh_blurb_scores()` (now guarded by an advisory lock; returns -1 if another run is active),
`record_ai_usage(p_provider, p_kind, p_units, p_cost_usd)`, `ai_spend_today()`,
`finish_account_deletion(p_user_id)`.

## Worker jobs

| Job | Does |
| --- | --- |
| `process_audio` | transcribe (checkpointed on the row so retries don't pay twice — B10) → moderate transcript + caption + title → **only if allowed** upload to public `audio/`; otherwise upload to private `quarantine/` and set `held` (unsure / provider down / over budget) or `removed` (severe). No moderation provider ⇒ `held` (fail closed). |
| `moderate_comment` | screen new comments; hide on violation (`hidden_at`, notify author) |
| `moderate_profile` | screen display name + bio changes; clear + notify on violation |
| `quarantine_audio` / `publish_audio` | move audio between `audio/` and `quarantine/` |
| `delete_audio` | existing |
| `delete_account` | delete storage (uploads, avatars, audio, quarantine) then the auth user (cascades rows) |

Scoring and push run as **leader-only** loops (advisory lock / SKIP LOCKED — B11). AI calls check
`AI_DAILY_BUDGET_USD`; over budget ⇒ transcription skipped (synthetic captions) and moderation
falls back to `held`.

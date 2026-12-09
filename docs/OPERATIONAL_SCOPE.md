# Poddn — operational readiness scope

> What Poddn needs to work end to end in production, checked against the code in this repo.
> Baseline: commit `144719c` ("Rename to Poddn; full username system"). On that commit
> `npm run typecheck`, `npm test` (web 40, worker 25, core 23 tests = 88) and `npm run test:db`
> (schema, RLS, RPC, usernames assertions on a real Postgres 16) all pass. Nothing here was
> taken from the docs on trust: every status below was read from code, and the claims marked
> **[probed]** were also reproduced against the real migrations in a throwaway Postgres.

## How to read this document

**Status:** ✅ done · 🟡 partial · ❌ missing.

**Priority**
- **P0**: must exist before anyone outside the team uses it (invited alpha / TestFlight with real accounts and real data).
- **P1**: needed for public launch and for App Store / Google Play / Alexa approval.
- **P2**: soon after launch.

**Effort** (one engineer, includes tests): **S** ≤ 2 days · **M** 3–8 days · **L** 2+ weeks.

**Scorecard** (area-table rows): 17 ✅ · 69 🟡 · 94 ❌.

**Evidence** cites files (and lines where useful). A row says "verify on device" where the
behaviour depends on OS or hardware that can't be proven from code alone.

---

## 1. Executive summary

### Where the product stands

The *software* is far ahead of the *operation*. The data model, RLS, ranking SQL, audio
pipeline, device pairing, Alexa endpoint (with real request-signature verification), the
shared voice grammar and the username system are built and tested. What is missing is everything
that turns a codebase into a service: **no environment exists** (no Supabase, Vercel, Railway,
EAS, Apple/Google/Amazon account, domain or mail sender is wired), **no one can be protected from
or protected against other users** (moderation is fail-open, there is no moderator tool, abuse
limits are thin and the ranking inputs can be forged without logging in), and **there is no
legal, store or compliance surface** (placeholder privacy/terms, no account deletion, no age gate,
no data export). There is also zero error tracking, analytics or alerting.

### Top 15 gaps (P0 first, then P1)

| # | Gap | Pri | Eff | Why it blocks |
| --- | --- | --- | --- | --- |
| 1 | **No real environments.** Nothing deployed; Supabase prod/staging, Vercel, Railway, EAS, domain, secrets, backups all unset. Sign-in is email-code only, and the hosted-Supabase default mailer is not a production sender, so users would not reliably receive codes. | P0 | L | Nothing works for anyone else. |
| 2 | **Ranking and counters can be forged with no account.** `record_listen` / `record_share` are granted to `anon` with a caller-chosen `listener_key` **[probed: 100 listens, 100 completions, 50 shares from zero auth]**; there is no CAPTCHA on sign-up and no throttle on comments, follows, likes or reports (200 identical reports accepted **[probed]**). | P0 | M | The algorithm's whole promise ("12 followers can reach 100k") is only as good as its inputs. |
| 3 | **Moderation is fail-open and has no human path.** No `OPENAI_API_KEY` means blurbs publish unmoderated (`services/worker/src/index.ts:41`); moderation errors publish and "flag" into a column nobody can read; captions, titles, comments, bios and avatars are never screened; there is no moderator console, suspension, or audit log. | P0 | M | Apple 1.2 / Play UGC rejection; real harm to testers. |
| 4 | **Removed content stays public.** Audio is uploaded to the **public** bucket *before* moderation (`processAudio.ts:329`) and moderation-removed blurbs never get a `delete_audio` job; a removed parent's title still shows on reply cards **[probed]**. | P0 | S | A takedown that doesn't take down. |
| 5 | **Report/block UX is incomplete.** Only blurbs can be reported, and the UI offers 2 of the 8 reasons; no comment/profile reports; no way to unblock or list blocks; you cannot block an anonymous author; profiles have no overflow menu. | P0 | M | Apple 1.2 hard requirement. |
| 6 | **Legal and age basics are placeholders.** `/privacy` and `/terms` literally say "replace before launch"; no community guidelines, support contact or DMCA agent; the sign-in screen mentions Terms but links nothing; there is no age gate anywhere. | P0 | M | TestFlight external review and any real-user data need a real privacy policy; COPPA exposure. |
| 7 | **No observability.** No Sentry/crash reporting in any app, no product analytics (the north-star metrics in SCOPE.md cannot be computed), worker exposes only `/health`, no alerts, no runbooks, no cost caps on OpenAI/Anthropic. | P0 | M | You'd be blind in the first week. |
| 8 | **Upload is single-shot and fragile.** No retry, progress, resume, offline queue or draft; a new UUID on every attempt (duplicates) and orphaned raw files on failure; whole file read into memory; a feed network error is shown as "You've heard everything new". | P0/P1 | M | First bad connection = lost recording. |
| 9 | **Account lifecycle: deletion and export missing.** No in-app delete (App Store 5.1.1(v), Play web-deletion URL), no data export (GDPR/CCPA), and deleting an auth user would cascade rows but orphan storage objects. | P1 | M–L | Store rejection + legal. |
| 10 | **Full trust & safety program.** Moderator console, appeals, strikes, CSAM/NCMEC and legal-hold runbook, DMCA agent, EU DSA / UK OSA position, proactive review of new-account and anonymous posts. | P1 | L | Required to operate UGC publicly. |
| 11 | **Staged distribution isn't actually implemented.** `tier` is computed but never read by `get_feed`; "≈50 guaranteed test listens from people who like the topic" is a random 20% pool; signed-out viewers aren't de-duplicated; the feed scans every candidate row with per-row function calls (won't scale). | P1 | M–L | The product's differentiator. |
| 12 | **Notifications are a stub.** Push asks for permission the moment you sign in, sends every like, has no preferences, no tap-to-open, no foreground handler, no badge; **sign-out leaves the push token registered** (next user on that phone gets the previous user's pushes); multiple worker replicas would double-send. | P1 | M | Retention loop + a privacy bug. |
| 13 | **Store submission readiness.** `eas.json` submit profile empty; no EAS project/credentials/APNs/FCM; `expo-updates` is configured in `app.config.ts` but **not installed**; no privacy manifest, listings, screenshots, review account (OTP-only login), iPad screenshots (`supportsTablet: true`). | P1 | M | Can't ship. |
| 14 | **Alexa certification risk.** Invocation name "podden", `usesPersonalInfo: false` while the skill links accounts, placeholder URLs, US/en-US only, and spoken-code linking is non-standard (Amazon may require OAuth account linking, **confirm with Amazon**). | P1 | M–L | Skill can't go live. |
| 15 | **Quality net is thin.** No mobile tests, no on-device e2e, no load test, no real-device matrix (AirPods, Ray-Ban Meta, car, Quest, Echo), no a11y audit (dim secondary text is ≈4.3:1), no playback interruption/unplug handling, no caching/offline, no i18n. | P1 | L | Hands-free is the product; it must be proven on hardware. |

### Verified defects found while reading (fix inside the work packages)

| ID | Defect | Evidence |
| --- | --- | --- |
| B1 | Sign-out does not remove the Expo push token; `push_tokens` is keyed `(user_id, token)`, so a shared phone keeps delivering the old account's notifications and a new login adds a second row for the same device. | `supabase-api.ts` `signOut()`; `schema.sql` `push_tokens` |
| B2 | Moderation-removed blurbs leave their processed audio in the public `audio` bucket. | `processAudio.ts:329,361-376`; only `delete_blurb()` enqueues `delete_audio` |
| B3 | Reply cards expose the title of a removed parent; `get_replies` never checks the parent's visibility. **[probed]** | `functions.sql:378-381, 545-559` |
| B4 | Username cooldown is bypassable: `onboarded_at` is client-writable, so set it to null, then change the handle again. **[probed]** | `20261202000001_usernames.sql:121`; `security.sql:33` grants `onboarded_at` |
| B5 | Handle "burning": while `onboarded_at` is null, handles change without limit; every released handle is locked for others for 30 days and the old name **redirects to the burner for 90 days**. One script can sweep desirable free handles. **[probed: `burn1.x` resolved to the burner]** | `20261202000001_usernames.sql:63-75,166-181` |
| B6 | `record_listen` / `record_share` forgeable from `anon`; `listener_key` is caller-chosen and `null` skips de-dupe. **[probed]** | `functions.sql:687-736`; `security.sql:159-160` |
| B7 | `profiles.avatar_url` (and any URL) is client-writable with no validation: arbitrary third-party image URLs (tracking pixels, offensive images) are accepted. **[probed]** | `security.sql:33` |
| B8 | Anonymous-author oracle: blocked-pair filtering hides an anonymous author's posts from the blocker, so block/unblock and watch what disappears. (Code reading, not probed.) | `functions.sql:479,511` |
| B9 | `check_handle` is callable by `anon` with no rate limit (handle enumeration/scraping). **[probed]** | `20261202000001_usernames.sql:198` |
| B10 | Worker retry re-runs the whole job, so a transient failure after transcription pays for Whisper again (up to 3×). | `processAudio.ts` (transcribe before `updateBlurb`); `fail_job` re-queues |
| B11 | Every worker replica runs its own scoring timer and its own push sender with no lock/claim: N replicas → N concurrent `refresh_blurb_scores()` and duplicate pushes. | `scoring.ts`, `push.ts:483-530`, `railway.json` `numReplicas` |
| B12 | Lock-screen artwork falls back to `${webUrl}/artwork.png`, which does not exist in `apps/web`. | `player.tsx:64`; `apps/web/public` has only `demo/` and `sw.js` |
| B13 | Feed network failure renders the "You've heard everything new" empty state (`isError` is never read). | `app/(tabs)/index.tsx:410-428` |
| B14 | Android App Links cover `/b/` and `/u/` but the app generates `/@handle` profile links; iOS AASA covers `/@*`. | `app.config.ts` intent filters; `profileUrlFor()` |
| B15 | `expo-updates` is not a dependency although `app.config.ts` sets `updates.url` and `runtimeVersion`; OTA would not work. | `apps/mobile/package.json` |

### Docs that overstate the code

| Doc claim | Reality |
| --- | --- |
| SCOPE: "guaranteed about 50 test listens… moves up a tier… gets a bigger audience" | `tier` is stored but unused by `get_feed`; the emerging pool is `random() * (1 + affinity)` over blurbs with < 50 listens in the last 72h (`functions.sql:520-523`). No guarantee, no gating. |
| SCOPE: "Block and report" | Report is blurb-only with 2 reasons in the UI; block has no list/unblock and is unavailable for anonymous authors. |
| SCOPE: "Saves (collections)" | `collections` table + RLS exist; no RPC, API method or screen creates or lists a collection. |
| ARCHITECTURE: "inbox badge updates live" (Realtime) | The tab layout polls every 60s (`(tabs)/_layout.tsx`); only `watchBlurb` uses Realtime. |
| Recorder copy: "Moderators can still see who posted" | No moderator exists and no tool can resolve an anonymous author. |
| DEPLOY: "reports queue… moderation review tooling is v2" | Apple 1.2 / Play UGC require a working report-handling process at v1. |
| worker README: "moderation unavailable → publish, flagged for review" | There is no review surface for `blurbs.moderation`. |
| SCOPE v1: transcripts on every blurb | Only when `OPENAI_API_KEY` is set and transcription succeeds. |
| `user_settings` table | Settings live only in AsyncStorage (`settings.tsx`); the table is unused. |

### What is genuinely solid (don't redo)

RLS-first design with `can_view_blurb` as the single read choke point and all functions pinned to
`set search_path`; counters maintained by triggers; `SKIP LOCKED` job queue with backoff;
device pairing (hashed secrets, expiry, per-account claim limit); Alexa request verification;
the −16 LUFS pipeline with real-ffmpeg tests; shared voice grammar; username rules enforced in the
database with live availability, history, redirects (web `permanentRedirect`, `get_profile`
fallback) and tests; avatar pick/crop/resize/upload; edit-profile screen; SQL ↔ TS ranking parity
tests; CI that runs typecheck, unit, DB tests and both builds.

---

## 2. Area-by-area scope

### 2.1 Accounts and identity (ACC)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| ACC-1 | Email-code sign-up / sign-in | 🟡 | `app/sign-in.tsx`; `supabase-api.ts` `sendCode/verifyCode`; `config.toml` `otp_length=6`; web `LinkForm.tsx` | Works against a real project: custom SMTP (own domain, SPF/DKIM/DMARC), branded template containing `{{ .Token }}`, 10-min expiry, bounded attempts, deliverability test to Gmail/iCloud/Outlook, dashboard rate limits set. Codes are not sent by Supabase's default mailer in production. | P0 | M |
| ACC-2 | Resend cooldown, wrong-code and rate-limit UX | ❌ | `sign-in.tsx` offers only "Use a different email"; raw error text toasted | 30–60s resend timer, clear "too many attempts", paste/autofill from SMS-style OTP, code field resets safely. | P0 | S |
| ACC-3 | CAPTCHA / bot friction on sign-up | ❌ | `signInWithOtp({ shouldCreateUser: true })` unprotected | Turnstile/hCaptcha enabled in Supabase Auth and wired into app + `/link`; email-send limits per IP/address. | P0 | M |
| ACC-4 | Apple / Google sign-in | ❌ | SCOPE v2; no provider code | Both providers map to the same profile by verified email; if any third-party login ships, Sign in with Apple ships too (guideline 4.8). Not required for an OTP-only app. | P2 | M |
| ACC-5 | App Review / test account | ❌ | OTP-only login; no static credential | A reviewer-usable account (e.g. a flagged password login or Supabase test OTP) documented in App Store Connect and Play review notes. | P1 | S |
| ACC-6 | Username selection at onboarding | ✅ | `app/onboarding.tsx` + `components/handle-field.tsx`; `20261202000001_usernames.sql` (`handle_problem`, `check_handle`, `enforce_handle`); `core/src/handles.ts`; `usernames_test.sql` | 3–24 `[a-z0-9_.]`, needs a letter, no leading/trailing `. _`, no `..`, lowercase, unique case-insensitive; live debounced check with 3 suggestions; DB is the authority. | — | — |
| ACC-7 | Reserved names | 🟡 | `reserved_handles` (~90 entries) + prefix/suffix rules (`^poddn\|podden`, `official\|support$`); `anonymous` reserved | Add: Alexa/product words, more route words, common impersonation targets, region/government words; keep list in one place and test against web/app route table so a route can never be shadowed by `/@handle`. | P0 | S |
| ACC-8 | Offensive / abusive names | ❌ | No profanity or slur list anywhere | Normalized (leetspeak, separators) blocklist applied to handle, display name, bio; reviewed by a human; reports for "inappropriate username". Confusables `l/I/1`, `rn/m` need a "looks like verified" check. | P0 | M |
| ACC-9 | Case-insensitivity | ✅ | `citext` unique; `enforce_handle` lowercases; `get_profile` lowercases input | — | — | — |
| ACC-10 | Change username later, cooldown, redirects | 🟡 | 7-day limit via `handle_history`; 30-day hold, 90-day redirect; web `permanentRedirect` (`app/u/[handle]/page.tsx:40`); mobile resolves via `get_profile` | Fix B4 (client-writable `onboarded_at`) and B5 (burning/redirect hijack): make `onboarded_at` server-set only, count every change toward a lifetime/daily cap, hold released handles for the **previous owner only**, and do not redirect a name the redirect-target never legitimately held for ≥ N days. | P0 | M |
| ACC-11 | Availability endpoint abuse limits | ❌ | `check_handle` granted to `anon`, unlimited (B9) | Auth-only or per-IP/user throttle (e.g. 30/min), no bulk enumeration, constant-time-ish responses. | P0 | S |
| ACC-12 | Default handle at sign-up | 🟡 | `handle_new_user` (usernames migration) derives it from the **email local part** | Privacy: stop publishing the email prefix (`sam.smith@corp.com` → `sam.smith`). Generate a neutral `voice4821`, force an explicit pick on onboarding step 1. | P0 | S |
| ACC-13 | Display name | 🟡 | ≤ 50 chars (schema); editable in `settings/profile.tsx`; unmoderated | Same moderation + impersonation rules as handle (`@`, "official", verified lookalikes); not empty. | P0 | S |
| ACC-14 | Avatar upload / crop / storage | 🟡 | `settings/profile.tsx` (picker, square crop, 512px JPEG); `supabase-api.ts` `uploadAvatar` → `avatars/{uid}/avatar-{ts}.jpg`; bucket 5 MB, jpeg/png/webp (`security.sql:168`) | Add: EXIF strip + size cap server-side, **image moderation** (omni-moderation accepts images) before it becomes public, delete previous object, `avatar_url` constrained to the project's storage host (B7), render on web profile/share pages (currently initials only), CDN resize, default avatars. | P1 | M |
| ACC-15 | Bio, links | ✅ | Bio ≤ 160 editable and shown; `website` + `socials` columns (20261215000001_profile_links.sql), shown as "Find me elsewhere" on web and mobile, `rel="nofollow ugc"`, https-only and per-site patterns enforced in the database, screened and clearable by moderators. Not yet hidden for brand-new accounts. | Bio moderated. Links (website + 1–3 socials) with `rel=nofollow`, scheme allow-list, hidden for brand-new accounts. | P1 (bio) / P2 (links) | S |
| ACC-16 | Edit profile screen | ✅ | `app/settings/profile.tsx` saves photo, name, handle, bio, interests in one request | Add dirty-state guard and field-level server errors. | — | — |
| ACC-17 | Sign out | 🟡 | `settings/index.tsx` calls `signOut()` then `router.replace('/')` | Also: unregister push token (B1), clear react-query cache, optimistic follow/like overrides (`card-store.ts` module maps), player queue, and drafts; confirm dialog. | P0 | S |
| ACC-18 | Session handling | 🟡 | `lib/supabase.ts`: AsyncStorage persistence, foreground-only refresh | Tokens in SecureStore (Supabase RN guidance; `expo-secure-store` is installed but unused); "session expired, sign in again" instead of silent failure; revoke other sessions; web cookies already via `@supabase/ssr`. | P1 | S |
| ACC-19 | Account deletion | ❌ | No RPC/UI/function; auth-user delete cascades DB rows but not `storage.objects`, Alexa/device refs, Expo push, Resend, analytics, backups | Settings → Delete account (re-auth with code), immediate hide, 30-day grace, hard delete job (storage purge, device tokens, reports anonymised not erased, replies detached), confirmation email, **public web page/URL** for the Play Data Safety form. | P1 | L |
| ACC-20 | Data export | ❌ | None | Request in Settings → job builds a zip (profile, own audio + transcripts, likes/saves/follows/comments, listening history, devices) → emailed expiring link; 30-day SLA runbook. | P1 | M |
| ACC-21 | Age gate | ❌ | No DOB/age anywhere | Neutral date-of-birth screen **before** account creation; < 13 blocked; 13–15 handled per region; store `birth_year` only; answers feed store age-rating questionnaires. | P0 | S |
| ACC-22 | Onboarding quality | 🟡 | 3 steps (name, ≥3 topics, device tour), not skippable | Add mic/notification priming (see SO-13), starter people to follow (DI-5), accept Terms/Guidelines with links, resume if killed. | P1 | M |
| ACC-23 | Listening without an account | ✅ | `anon` grants on read RPCs; `requireAuth()` gates writes | Signed-out listens need a stable device key (LI-11). | — | — |
| ACC-24 | Email change / recovery | ❌ | None | Verified email-change flow; "lost access" support path. | P2 | M |
| ACC-25 | Verified badge process | 🟡 | `is_verified` not client-writable; no tool or criteria | Criteria doc + moderator action; protect handles of verified people. | P2 | S |
| ACC-26 | Suspended / banned state | ❌ | No `status` on profiles; `create_blurb`/comments don't check one | See TS-8. | P0 | S |

### 2.2 Creating (CR)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| CR-1 | Record flow | ✅ | `app/record.tsx`: per-format caps, live meter, ≥ 3s, review, redo, anonymous + duet toggles | — | — | — |
| CR-2 | Mic permission denied path | 🟡 | `record.tsx:93-97` toasts only | "Open Settings" deep link; explanation screen before first prompt. | P1 | S |
| CR-3 | Interruptions (call, Siri, alarm, other app) | ❌ | No AppState or interruption listeners (`grep` finds only static `doNotMix`) | Partial take is kept and resumable; clear UI; never post a truncated take silently. Verify on device. | P1 | M |
| CR-4 | Background / lock-screen recording | 🟡 | `shouldPlayInBackground: true` while recording; Android permissions only `RECORD_AUDIO`, `BLUETOOTH_CONNECT` | Decide policy (stop on background vs continue). If continue: iOS audio background mode (present) + Android microphone foreground service and notification. | P1 | M |
| CR-5 | Bluetooth / glasses mic | 🟡 | `record.tsx:102-111` regex-picks an input; chip shows "Using …" | iOS Bluetooth HFP caps quality (narrowband) — tell the user and let them choose; test AirPods, Pixel Buds, Ray-Ban Meta, car kit. | P1 | M |
| CR-6 | Upload transport | 🟡 | `supabase-api.ts` `publish()`: whole file via `File.arrayBuffer()`, single `upload`, `Crypto.randomUUID()` per call, then `create_blurb` | Same blurb id across retries (treat unique-violation as success), exponential retry, progress, resumable (TUS) for > 6 MB, cancel; double-tap/voice "post it" can't create two. | P0 | M |
| CR-7 | Offline queue + drafts | ❌ | None; recording lives in cache dir only | Persist take + metadata, retry on connectivity/app start, show "waiting to upload"; drafts list; survive app kill. | P1 | M–L |
| CR-8 | Orphan cleanup | ❌ | Upload may succeed while `create_blurb` fails; raw files never GC'd; any file name allowed under own folder (`security.sql:172`) | Scheduled job deletes `uploads/*` older than 24h with no blurb; per-user storage quota; reject non-audio magic bytes. | P0 | S |
| CR-9 | Processing states | 🟡 | Author sees `processing/failed` in `get_profile_blurbs`; toast via `watchBlurb` only while the subscription lives | Visible states + reasons on own profile, push "your blurb is live / couldn't be published", retry for transient fail, link to appeal when removed. | P1 | M |
| CR-10 | Failure recovery | 🟡 | 3 attempts, quadratic backoff (`fail_job`); permanent errors mark `failed` | Resubmit from the failed item without re-recording (keep raw 24h); alert on queue age (OB-4). | P1 | S |
| CR-11 | Edit caption / topic / title | 🟡 | `update_blurb()` exists (`functions.sql:314`) but is not in `PoddnApi` or any UI; cannot clear a field (`coalesce`); no moderation; works on removed rows | UI + API; empty clears; edits re-screened; blocked on removed/failed rows; edit history for moderators. | P1 | S–M |
| CR-12 | Delete post | 🟡 | `delete_blurb` + UI in `blurb/[id].tsx` (no confirm step); queues `delete_audio` | Confirmation, undo toast, replies detached cleanly (B3), counters verified. | P0 | S |
| CR-13 | Transcript correction | ❌ | `transcript_segments` jsonb; no editor | Author can fix captions (accessibility). | P2 | M |
| CR-14 | Mentions | ❌ | `mention` enum/UI/push copy exist but nothing ever creates one | Parse `@handle` in caption/transcript (handle-history aware), notify, block-aware. | P2 | M |
| CR-15 | Hashtags | ❌ | Fixed 20-topic taxonomy only | Decide: topics-only (recommended) vs free tags; if tags, moderation + trending. | P2 | M |
| CR-16 | Followers-only posts | 🟡 | `visibility` in DB and read paths; `publish()` never sends it; storage is public | Decide scope; if shipped, audio needs signed URLs (also needed for v3 paywall). | P2 | M |
| CR-17 | Server-side audio validation | 🟡 | ffmpeg timeout 10 min; 100 MB cap; whole file buffered (`store.download`) | Probe-first (container, codec, duration) before decode; hard `-t` limit; stream to disk; memory budget per job. | P1 | S–M |
| CR-18 | Language | 🟡 | Whisper auto-detects `language`; search config hard-coded `'english'` | Per-language FTS or `simple` fallback; non-English captions tested. | P2 | M |
| CR-19 | Replies and duets | ✅ | `create_blurb` parent/duet; 30/hr limit; block-aware | — | — | — |

### 2.3 Listening (LI)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| LI-1 | For You correctness | 🟡 | `get_feed` (`functions.sql:437-531`): 70/20/10 mix, affinity from 30-day completed listens, blocks, already-finished excluded; SQL↔TS parity tests | Fix per DI-4 / LI-3; signed-out viewers get no "already heard" exclusion (`v_key` null) so the same top items repeat each launch → persist a device key and pass it. | P1 | M |
| LI-2 | Staged distribution | ❌ | `tier` written (`:244,:765`) but never read; no per-blurb exposure budget | Implement the doc: each new blurb gets a measured test audience (topic-matched), promotion thresholds gate how widely it is served; simulation test proving a 12-follower author can reach tier 3. | P1 | L |
| LI-3 | Feed query scalability | ❌ | `cand` CTE evaluates `is_blocked_between` and a `NOT EXISTS listens` per row over 60 days of ready blurbs (`:501-515`) | Pre-select top-K by score via index, then apply per-viewer filters; `EXPLAIN` at 1M blurbs / 100M listens; budget < 50 ms p95. | P1 | M |
| LI-4 | Pagination / end of feed | 🟡 | `use-feed.ts`: exclude last 200 + `before` (only used by Following); no "caught up" state | Opaque cursor or server-side seen set; footer when exhausted; no repeats after 200. | P1 | S–M |
| LI-5 | Feed error / offline states | ❌ | B13; no NetInfo anywhere | Distinct loading / error+retry / offline banner / empty states on every list. | P0 | S |
| LI-6 | Playback engine | ✅ | `providers/player.tsx`: one `AudioPlaylist`, rate, lock-screen next/prev, narrator | Verify on device (iOS + Android). | — | — |
| LI-7 | Audio focus (calls, nav prompts) | ❌ | `interruptionMode: 'doNotMix'`, no resume logic | Pause on call/other app, resume policy, optional ducking so navigation voice works in a car. | P1 | M |
| LI-8 | Headphone unplug / BT disconnect | ❌ | None | Pause on route loss (iOS/Android), resume rules. Verify on device. | P1 | S |
| LI-9 | Lock screen / control center artwork | 🟡 | B12 broken fallback; seek disabled by design | Real artwork route (`/artwork.png` or per-blurb OG image); correct metadata after skip. | P1 | S |
| LI-10 | CarPlay / Android Auto | ❌ | Works only as a Bluetooth audio source | Apple CarPlay audio entitlement + Android media browser service. | P2 | L |
| LI-11 | Listen tracking integrity | 🟡 | `reportListen` fire-and-forget; errors swallowed; lost if app killed; signed-out calls send no key; server accepts anything (B6) | Persisted event queue with retry and idempotency key, stable device key, server rejects `listened_ms` greater than elapsed wall time, per-key rate limit, anonymous listens counted separately. | P0 | M |
| LI-12 | Preload / cache | ❌ | `playlist.add(uri)` for every item; no cache policy | Preload next 2, LRU disk cache (e.g. 200 MB), stall metrics, CDN in front (PI-4). | P1 | M |
| LI-13 | Offline listening | ❌ | None | Saved/queued blurbs available offline. | P2 | L |
| LI-14 | Captions while listening | ✅ | `live-caption.tsx`, `transcript_segments` | Needs OPENAI key; show "captions unavailable" when absent. | — | — |
| LI-15 | Sensitive-content controls | ❌ | Moderation categories stored but no explicit flag/filter | Author "explicit" flag + viewer filter; store age-rating answers. | P1 | M |
| LI-16 | Sleep timer, skip-ahead | ❌ | None | Nice-to-have for car/bed use. | P2 | S |
| LI-17 | Web `/listen` (browser, Quest) | 🟡 | `Listener.tsx` + gamepad + speech; service worker is a no-op | Test on real Quest browser; autoplay and Web Speech availability fallbacks. | P1 | S–M |

### 2.4 Social (SO)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| SO-1 | Follow / unfollow | ✅ | RLS `follows_*`, counters trigger, block-aware, notify | Rate limit (TS-9). | P0 | S |
| SO-2 | Followers / following lists | ❌ | `follows_read` only shows your own rows (`security.sql:51`); no RPC or screen | `get_followers/get_following` RPCs (block-aware, paginated), tappable counts, remove-follower. Decide privacy of lists. | P1 | M |
| SO-3 | Likes | ✅ | RLS + counter + notification (deduped 1h) | Rate limit. | P0 | S |
| SO-4 | Saves and collections | 🟡 | `saves` ✅, Saved tab ✅; `collections` unused | Ship collections UI or delete the table from scope. | P2 | M |
| SO-5 | Comments | 🟡 | `comments/[id].tsx`; RLS insert/delete; `get_comments` limit 50 | Moderate text (TS-5), rate limit, pagination, author/blurb-owner delete UI (RLS allows it; no API), report, blocked-user filtering ✅ already. | P0 (moderation, limit) / P1 (UI) | M |
| SO-6 | Threaded comments | ❌ | Flat | Optional. | P2 | M |
| SO-7 | Voice replies thread | 🟡 | `blurb/[id].tsx` queues original + direct replies; `get_replies` limit 30, no UI pagination, only direct children | Paginate, show reply count correctly, handle deep threads, removed-parent state (B3). | P1 | S |
| SO-8 | Duets | 🟡 | `is_duet` surfaces in feed with `parent` link | UX for "in reply to"; no audio mixing needed. | P2 | S |
| SO-9 | Share | ✅ | Native share sheet; `/b/[id]` page with OG tags + `opengraph-image.tsx` | Add audiogram/video export for TikTok/IG (platforms won't play audio links). | P2 | M |
| SO-10 | Deep / universal links | 🟡 | `app.config.ts` associatedDomains + intent filter; AASA and assetlinks routes; `+native-intent.tsx` | Needs real domain, `APPLE_TEAM_ID`, `ANDROID_CERT_SHA256`, no redirects on `/.well-known`, B14 fix, deferred deep link after install. | P1 | M |
| SO-11 | In-app notifications | 🟡 | `inbox.tsx`; limit 50; marks all read after 1.5s | Group ("X and 4 others"), paginate, per-item read, empty/error states, realtime instead of 60s poll, "your blurb is live/removed" types. | P1 | M |
| SO-12 | Push permission UX | 🟡 | `lib/push.ts` asks right after sign-in with no explanation | Prime at a moment of value (first reply/follow), explain, handle denied (Settings link), Android 13 permission. | P1 | S |
| SO-13 | Push delivery | 🟡 | `services/worker/src/push.ts`: Expo only, all types, no preferences; no APNs/FCM credentials; no receipts; partial-failure duplicates; B11 | EAS push credentials, per-type prefs and quiet hours, collapse bursts, receipts → prune tokens, claim rows atomically (`update … returning`). | P1 | M |
| SO-14 | Push open / foreground behaviour | ❌ | No `setNotificationHandler`, no response listener | Tap opens the blurb/profile; foreground banner policy. | P1 | S |
| SO-15 | Notification preferences | ❌ | `user_settings` unused | Per-type toggles (likes, follows, replies, comments, product). | P1 | S–M |
| SO-16 | Badge counts | ❌ | Unread dot only (`tab-bar.tsx`) | Icon badge from server unread count. | P1 | S |
| SO-17 | Profile actions menu | ❌ | `profile-view.tsx` has follow only | Report, block/unblock, share profile, copy link. | P0 | S |
| SO-18 | Email digests / invites / referrals | ❌ | None | Growth after launch. | P2 | M |
| SO-19 | Realtime counters | ❌ | None | Optional. | P2 | S |

### 2.5 Discovery (DI)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| DI-1 | Blurb search | 🟡 | `search_blurbs`: `websearch_to_tsquery('english')` × quality, GIN index; min 2 chars in UI; no paging | Pagination, snippets/highlights, recent searches, empty state, input length cap, non-English config. | P1 | M |
| DI-2 | People search | 🟡 | `search_profiles`: `ilike` + trigram index; UI shows top 5 | Rank by relevance + activity, hide suspended/blocked, "see all". | P1 | S |
| DI-3 | Topics | ✅ | 20 topics in DB, core `TOPICS`, Alexa model; topic channel screen | Topic changes need migration + core release + Alexa model redeploy — document it. | — | — |
| DI-4 | Trending | 🟡 | 24h velocity (`refresh_blurb_scores`), 7-day window; Discover "rising" fakes it by filtering 30 For You items client-side (`discover.tsx:24`) | Real `rising` RPC; protected from forged shares/listens (B6); trending people/topics. | P1 | M |
| DI-5 | People suggestions | ❌ | None | "Who to follow" at onboarding and in Discover (topic overlap, activity, not already followed/blocked). | P1 | M |
| DI-6 | Cold start | ❌ | Empty DB → "You've heard everything new"; `seed-demo.ts` creates synthetic users | Seed/editorial strategy and invite waves; clearly label synthetic content or remove it before launch (never mix fake "people" into the real feed). | P0 (decision) / P1 | M |
| DI-7 | Web SEO | 🟡 | OG pages ✅; `force-dynamic` on `/b` and `/u`; no `sitemap.xml`/`robots.txt` | Sitemap, robots, cached/ISR pages, `noindex` rules for anonymous/removed content. | P1 | S–M |
| DI-8 | Editorial / featured | ❌ | None | Curated lists, topic-of-the-day. | P2 | M |

### 2.6 Trust and safety (TS)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| TS-1 | Report a blurb | 🟡 | `supabase-api.ts` `report()`; UI Alert in `blurb/[id].tsx:55-56` offers spam + harassment only; DB allows 8 reasons; unlimited duplicates **[probed]** | Full reason list + optional details, de-dupe per reporter/target, reporter throttle, confirmation, web share-page report link. | P0 | S–M |
| TS-2 | Report comments, profiles, voice replies | ❌ | `reports.comment_id` exists, no API/UI; no profile target | Add `profile_id` target; UI for each surface; reporter sees status. | P0 (comments) / P1 | M |
| TS-3 | Block / unblock / blocked list | 🟡 | `block()` via direct insert; trigger unfollows; feed/search/comments filtered; **no unblock, list or profile entry point**; anonymous authors can't be blocked (`blurb/[id].tsx:57`) | Block from profile + blurb + comment; blocked-users screen with unblock; `block_author_of(blurb_id)` RPC so anonymous abuse can be blocked without revealing identity (B8). | P0 | M |
| TS-4 | Mute / "not interested" | ❌ | None | Mute without telling, "show less like this" feeding affinity. | P1 | M |
| TS-5 | Automated moderation | 🟡 | OpenAI omni-moderation on the transcript only; auto-remove categories (`moderate.ts:8-14`); fail-open (B-section #3) | **Fail closed in prod** (refuse to boot without keys; hold `pending_review` when the service is down); screen caption, title, comments, display name, bio, avatar; tune thresholds on a labelled sample; notify the user on removal. | P0 | M |
| TS-6 | Moderator tooling | ❌ | No admin route, role, audit log or queue (DEPLOY.md defers to v2) | **P0 minimum:** `moderator` role, saved SQL queue of open reports and flagged blurbs, SECURITY DEFINER `mod_*` RPCs (remove, restore, suspend, dismiss) writing an `audit_log`, runbook with 24h SLA. **P1:** web console with audio player + transcript, user history, canned reasons, SLA timers. | P0 / P1 | M / L |
| TS-7 | Appeals | ❌ | None | Notification with reason + appeal link; separate reviewer; outcome recorded (DSA Art. 20 style). | P1 | M |
| TS-8 | Suspension / ban / shadow-limit | ❌ | No `profiles.status`; create/comment RPCs don't check one | `status` (`active/limited/suspended`), enforced in RPCs and RLS, auth-level ban for severe cases, ban-evasion signals (email domain, device key). | P0 | M |
| TS-9 | Rate limits and spam | 🟡 | Only `create_blurb` 30/h (`functions.sql:302`) and device-claim failures 10/h; **[probed]** reports/likes/follows/comments unthrottled | One `enforce_rate_limit(key, max, window)` helper used by comments, follows, likes, reports, shares, listens, check_handle, pair start/poll; sign-up and OTP limits; new-account ramp (fewer posts/day, no links). | P0 | M |
| TS-10 | Ranking-input integrity | ❌ | B6 | Server-validated listen/share events, per-device caps, anomaly job flags suspicious blurbs/accounts and discounts them. | P0 / P1 | M–L |
| TS-11 | Anonymous-mode controls | 🟡 | Author stored privately; reads masked everywhere (`blurb_cards`); never in profiles/Following | New accounts can't post anonymously for N days / daily cap; moderators can resolve author (audited); fix oracle B8; policy text matches reality; law-enforcement request process. | P0 | S–M |
| TS-12 | Removed-content hygiene | ❌ | B2, B3 | Removal deletes/quarantines audio, hides from parent cards, notifications and Alexa queues; evidence copy retained privately for legal. | P0 | S |
| TS-13 | CSAM and illegal content | ❌ | Only the text category `sexual/minors` auto-removes; raw upload deleted after processing; no preservation, no reporting path | Written policy + counsel; NCMEC CyberTipline process (18 U.S.C. § 2258A on actual knowledge), private evidence bucket + legal hold, escalation contacts, self-harm crisis-resource interstitial, terrorism/threat handling and law-enforcement intake. | P1 (policy P0) | M |
| TS-14 | Apple 1.2 UGC checklist | 🟡 | Filter ◐, report ◐, block ◐, contact ❌, 24h action ❌ | All five items demonstrably present and described in review notes. | P1 | — |
| TS-15 | Google Play UGC policy | 🟡 | Same gaps | In-app report/block, moderation, content rating (IARC), Data Safety, account-deletion URL. | P1 | — |
| TS-16 | Proactive review | ❌ | None | First N posts of new accounts and all anonymous posts get a second automated pass + sampled human review. | P1 | M |
| TS-17 | Bot, brigading, impersonation | ❌ | None | Signals and weekly review (shared device key, follow bursts, copy-paste comments); impersonation report reason + verified-lookalike check. | P1 | M |
| TS-18 | Reporter feedback and transparency | ❌ | None | "We reviewed your report" notification; periodic transparency summary. | P2 | S |

### 2.7 Devices (DV)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| DV-1 | Glasses / earbuds via Bluetooth controls | 🟡 | Lock-screen next/prev (`player.tsx:153-163`) | Device matrix: AirPods, Pixel Buds, Ray-Ban Meta (temple swipe, "Hey Meta"), a car head unit; document what each gesture does. | P1 | M |
| DV-2 | Phone voice commands | 🟡 | `providers/voice.tsx` (expo-speech-recognition, needs dev build); shared grammar tested | Test offline/on-device recognition by locale, iOS per-request time limit, battery of always-on mode, App Review justification for continuous mic use. | P1 | M |
| DV-3 | Hands-free screen | ✅ | `app/hands-free.tsx` with labels | e2e script (QA-8). | — | — |
| DV-4 | Alexa endpoint | ✅ | `app/api/alexa/route.ts`, `lib/alexa/verify.ts` (cert URL, SAN, chain, signature, 150s), skill-id check, tests | — | — | — |
| DV-5 | Alexa certification package | 🟡 | `skill.json`: URLs on `poddn.com`, `usesPersonalInfo:false`, US + en-US only, invocation "podden" | Real URLs/icons, truthful privacy flags, invocation name cleared with Amazon (single-word brand names need justification), examples that recognise, test on a real Echo, **decide OAuth vs spoken-code linking** (confirm Amazon's current policy). | P1 | M–L |
| DV-6 | Alexa edge cases | 🟡 | Handler covers PlaybackStarted/NearlyFinished/Finished/Stopped/Failed; stateless token | Resume after interruption, multi-user households, error-rate alerting, SSML length, locale roadmap. | P1 | M |
| DV-7 | Device API auth | ✅ | 32-byte secrets, SHA-256 at rest, revoke + list in `settings/devices.tsx` | Add token TTL/rotation, scopes (read/react/comment), per-user device cap, last-used IP/country. | P1 | M |
| DV-8 | Device API rate limiting | ❌ | None in code; DEPLOY.md only lists manual Vercel Firewall rules | Edge rules + app limiter keyed by IP and token on `/pair/*`, `/command`, `/listen`, `/comments`; body size caps. | P0 | S–M |
| DV-9 | Pairing hardening | 🟡 | `start_device_link` unauthenticated; claim failures 10/h per account; many accounts can still guess codes | IP limits on start/poll; lock a code after N global failures; confirm screen ("Link **Alexa in Kitchen**?") before claim. | P1 | S |
| DV-10 | VR / web listener | 🟡 | `/listen`, PWA manifest, controller mapping | Real Quest test; fallback when Web Speech is unavailable. | P1 | S–M |
| DV-11 | Meta Wearables toolkit, Android XR, Siri/Google intents | ❌ | v2 in SCOPE | Native modules / App Intents. | P2 | L |

### 2.8 Platform and infrastructure (PI)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| PI-1 | Supabase projects | ❌ | `config.toml` is local-only; local runs PG 17 while tests/CI use PG 16 | Staging + prod (Pro plan: PITR, no auto-pause), region chosen near Vercel/Railway, one Postgres major version everywhere. | P0 | M |
| PI-2 | Migration workflow | 🟡 | 4 files; `supabase db push` in DEPLOY; types hand-maintained in `core/types.ts` | CI applies to staging, manual approval to prod, lint (squawk), generated types diffed in CI, rollback notes, never seed demo data in prod. | P0 | S–M |
| PI-3 | Auth configuration | ❌ | Dashboard-only; see ACC-1/3 | SMTP, template, site URL, redirect `poddn://**`, OTP 6/10 min, rate limits, CAPTCHA, JWT/refresh settings pushed via `supabase config push`. | P0 | M |
| PI-4 | Storage and CDN | 🟡 | Buckets + policies in migration; audio public, 1-year cache; no quota/GC | Orphan GC (CR-8), quotas, CDN in front of `audio` (egress is the main cost: ≈0.7 MB per 90s listen), signed URLs before any gated content. | P0 / P1 | S / M |
| PI-5 | Realtime | 🟡 | Publication includes `notifications`, `blurbs` | Use or remove `notifications`; connection-limit review. | P2 | S |
| PI-6 | Backups / DR | ❌ | None | PITR on, restore drill documented, storage replicated off-platform, RPO/RTO stated. | P1 | M |
| PI-7 | DB performance at scale | 🟡 | Sensible indexes; `listens` unbounded; scoring recomputes all 60-day blurbs every 5 min with correlated subqueries | Partition/prune `listens` with rollups, incremental scoring, `pg_cron` maintenance, Supavisor pooling for serverless, synthetic-scale `EXPLAIN` suite. | P1 | L |
| PI-8 | Railway worker | 🟡 | Multi-stage Dockerfile, healthcheck, restart policy, 60s drain, `numReplicas: 1` | Env separation, advisory lock for scoring / claim-based push (B11), memory + disk limits, stale-lock reclaim (10 min) vs long jobs, failed-job alert and requeue tool, concurrency tuning from load test. | P1 | M |
| PI-9 | Vercel project | ❌ | `next.config.ts` has rewrites/CORS only | Project + domains + env per environment, security headers (CSP, HSTS, frame, referrer), region near Supabase (Alexa has a response-time budget), ISR/`s-maxage` on share pages, Firewall rules (DV-8). | P0 | M |
| PI-10 | EAS | ❌ | `eas.json` minimal; `submit.production: {}`; `EAS_PROJECT_ID` unset | `eas init`, per-profile env (staging vs prod Supabase), iOS certs + APNs key, Android keystore + FCM v1, internal distribution builds first. | P0 (dev/internal) / P1 (store) | M |
| PI-11 | OTA updates | ❌ | B15 | Install `expo-updates`, channel↔branch mapping, rollout + rollback procedure, runtime version policy documented. | P1 | S |
| PI-12 | Secrets | 🟡 | `.env.example` files, `.gitignore`; service key server-side only | Inventory + owner + rotation, secret scanning/push protection on GitHub, separate keys per environment, no `EXPO_PUBLIC_*` secrets. | P0 | S |
| PI-13 | Environments | ❌ | Local + demo only | dev / staging / prod matrix across Supabase, Vercel, Railway, EAS, Alexa (dev vs live skill), OpenAI/Anthropic projects. | P0 | S–M |
| PI-14 | CI/CD | 🟡 | `ci.yml`: typecheck, test, test:db, build web + worker | Add mobile export + `expo-doctor`, EAS workflows for builds/submit, migration deploy, Dependabot/Renovate, lint (no ESLint config today), `npm audit`, branch protection. | P1 | M |
| PI-15 | Domain, DNS, mailboxes | ❌ | `BRAND.webHost = 'poddn.com'` (owned; DNS at GoDaddy, A → Vercel) | Domain owned; DNS for Vercel + mail auth; `support@ abuse@ dmca@ privacy@` working; `/.well-known/*` served without redirects. | P0 | S |
| PI-16 | Third-party accounts | ❌ | None created | Apple Developer, Google Play, Amazon developer, OpenAI + Anthropic orgs with spend caps and data-retention settings, Resend/SMTP, Sentry, uptime monitor. | P0 | S |

### 2.9 Observability and operations (OB)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| OB-1 | Error / crash tracking | ❌ | No Sentry-class SDK in any package | Sentry (or equivalent) in mobile (with source maps from EAS), Next.js and worker; release + environment tags; PII scrubbed. | P0 | S–M |
| OB-2 | Logging | 🟡 | Worker JSON logger; web `console.error` only | Log drain from Vercel/Railway, request ids across worker → DB, retention policy, no PII in logs. | P0 | S |
| OB-3 | Metrics | ❌ | `/health` JSON only | Queue depth and oldest-job age, upload→ready latency p50/p95, failure rate, scoring lag, API p95, Alexa error rate, DB slow queries. | P1 | M |
| OB-4 | Alerts and uptime | ❌ | Railway restarts only | Pager alerts: worker down, oldest job > 5 min, failed jobs > N, scoring stale, OTP send failures, 5xx spikes, budget thresholds; uptime checks on `/api/v1/feed`, `/listen`, `/api/alexa`, `/health`. | P0 | S–M |
| OB-5 | Product analytics | ❌ | None; only `listens` rows | Event schema (open, sign-up funnel, record → post, reply, surface/device, screen-off listening) + tool; SQL views for speak rate, reply rate, long-tail reach, hands-free share, D1/D7/D30; consent where required. | P1 | M |
| OB-6 | Runbooks and on-call | ❌ | None | Runbooks: queue stuck, OTP not delivered, push failing, Alexa errors, bad deploy rollback (Vercel/EAS), takedown emergency, key leak, CSAM escalation. Named on-call. | P0 (minimum) / P1 | S / M |
| OB-7 | Support channel | ❌ | No contact anywhere in app or site | Support email, in-app "Contact us / report a problem" with diagnostics, status page. | P0 / P1 | S |
| OB-8 | Cost controls | ❌ | No limits; B10 | OpenAI and Anthropic hard monthly caps and alerts, per-user daily upload-minute cap, don't re-transcribe on retry, CDN egress budget, dashboards. Rough unit costs to model (verify current prices): Whisper per audio minute, ~0.5 MB/min stored, ~0.7 MB egress per 90s listen. | P0 (caps) / P1 | S / M |
| OB-9 | Audit log | ❌ | None | Every moderator/admin action recorded and immutable. | P0 | S |
| OB-10 | Feature flags / kill switches / min version | ❌ | None | `app_config` row polled at launch: disable uploads, anonymous posting, push, force-upgrade. | P1 | M |
| OB-11 | Client performance monitoring | ❌ | None | Startup, feed TTI, stall rate (Expo Observe or Sentry). | P1 | S |

### 2.10 Legal, compliance and store (LG)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| LG-1 | Privacy policy | 🟡 | `apps/web/app/privacy/page.tsx`: "Placeholder — replace…" | Counsel-reviewed: data categories (email, audio, transcripts, listening history, device + push tokens, Alexa id, logs), purposes, processors (Supabase, Vercel, Railway, OpenAI, Anthropic, Expo, Amazon, mail, Sentry, analytics), retention, rights, transfers, children, anonymous-post disclosure, contact/DPO. | P0 | M |
| LG-2 | Terms of service / EULA | 🟡 | `terms/page.tsx` placeholder | Licence grant, UGC conduct, anonymous-mode terms, DMCA, termination, governing law; Apple's UGC "no tolerance" language. | P0 | M |
| LG-3 | Community guidelines | ❌ | None | Public page, referenced by report flow and moderator reasons. | P0 | M |
| LG-4 | In-app legal links | ❌ | `sign-in.tsx` text only; none in Settings | Tappable Terms/Privacy/Guidelines at sign-up, in Settings, About, licences. | P0 | S |
| LG-5 | GDPR / CCPA program | ❌ | None | Lawful bases, DPAs with processors (confirm OpenAI/Anthropic audio/text retention terms), records of processing, DSAR runbook (ACC-19/20), cookie notice if analytics added to web. | P1 | M–L |
| LG-6 | COPPA / minors | ❌ | None | ACC-21 plus deletion process if an under-13 is found; store age ratings. | P0 / P1 | S |
| LG-7 | Copyright | 🟡 | Owner decision (Dec 2026): no registered DMCA agent. Complaints go to safety@ (/safety#copyright), content is removed, repeat infringers are terminated. Without a registered agent Poddn can't claim the DMCA §512 safe harbor. | Revisit if music or other copyrighted audio becomes a problem. | P1 | S |
| LG-8 | EU DSA / UK Online Safety Act | ❌ | None | Decide launch geographies; contact point, notice-and-action, statements of reasons, appeals, risk assessment where applicable. | P1 | M |
| LG-9 | Apple privacy labels | ❌ | None | Inventory: contact info, user content (audio), identifiers, usage data, diagnostics; no tracking → no ATT. | P1 | S |
| LG-10 | Apple privacy manifest | ❌ | No `ios.privacyManifests` in `app.config.ts` | Required-reason API declarations verified from an actual EAS build. | P1 | S |
| LG-11 | Permission strings and manifests | 🟡 | Mic, speech, photos strings present; Android lacks explicit notification/foreground-service entries | Verify merged manifests from `expo prebuild`; add what the final feature set needs. | P1 | S |
| LG-12 | Store listings and assets | ❌ | Only icon/splash/adaptive icon | Name/trademark clearance for "Poddn", subtitle, keywords, descriptions, category, age-rating answers, support + marketing + privacy URLs, screenshots (iPhone 6.9/6.5, **iPad because `supportsTablet: true`** — or turn it off), preview video, Play feature graphic, Data Safety, IARC, closed-testing requirement for new Play accounts (verify current rule). | P1 | M |
| LG-13 | Trademark / brand / handles | ❌ | `BRAND` constant; Alexa name "podden" | Trademark search, domain, social handles, Alexa invocation rights. | P0 | S |
| LG-14 | Third-party licences | ❌ | None | In-app licences screen (fonts OFL, lucide ISC, MIT stack). | P2 | S |
| LG-15 | AI-processing and voice-data disclosure | ❌ | Audio → OpenAI; text → OpenAI + Anthropic | Say so in policy; ToS bans scraping/voice cloning; consider watermarking. | P1 | S |
| LG-16 | Export compliance | ✅ | `ITSAppUsesNonExemptEncryption: false` | — | — | — |

### 2.11 Quality (QA)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| QA-1 | Screen-reader accessibility | 🟡 | ~30 `accessibilityLabel`s (tab bar, action rail, record, hands-free); full-screen pager and double-tap-like have no custom accessibility actions | VoiceOver/TalkBack pass on every flow: actions (like/save/next) as accessibility actions, focus order, dynamic type, 44pt targets, `accessibilityLiveRegion` for toasts. | P1 | M |
| QA-2 | Contrast and motion | 🟡 | `textTertiary` is white at 44% on `#0D0623` (≈4.3:1 by my estimate, below 4.5:1 AA for small text); no `reduceMotion` handling for aurora/animations | Meet WCAG AA, honour reduce-motion/transparency. | P1 | S |
| QA-3 | Deaf / hard-of-hearing | 🟡 | Live captions on feed; transcripts on web; text comments; haptics; no text-first mode | Captions fall back gracefully when transcription fails; **read-first feed mode** (swipe transcripts with audio off); visual equivalents for every earcon; caption correction (CR-13). | P1 | M |
| QA-4 | Localization readiness | ❌ | All strings inline; English FTS; Alexa en-US | Pick launch languages; extract strings (i18n lib), locale-aware dates/numbers, RTL check; narrator/TTS locale. | P2 | M–L |
| QA-5 | Empty / error / loading states | 🟡 | `EmptyState` used; spinners only; no error boundaries or retry | Error boundary per route, retry buttons, skeletons, offline banner. | P0 (feed + global boundary) / P1 | S–M |
| QA-6 | Performance | ❌ | Unmeasured; blur/aurora on every page | Budgets (cold start, feed TTI, 60fps swipe on a mid Android), battery with always-on voice. | P1 | M |
| QA-7 | Unit tests | 🟡 | 88 tests pass; **none for mobile** | `jest-expo` + RNTL for session, use-actions, card-store, player queue; coverage gate in CI. | P1 | M |
| QA-8 | Integration tests | 🟡 | Worker with real ffmpeg; DB with real Postgres incl. role switching | RLS negative tests for every policy and storage policy, RPC fuzz for the new probes above. | P1 | S–M |
| QA-9 | On-device e2e | ❌ | None | Maestro/Detox (or EAS Workflows + simulators): sign-in with test OTP, onboarding, record → post → live, like/follow, deep link, push tap, hands-free. | P1 | M–L |
| QA-10 | Load test | ❌ | None | k6 on `get_feed`, `/api/v1/*`, `/api/alexa`; worker upload throughput; targets agreed (e.g. 10k DAU, 100 posts/min peak). | P1 | M |
| QA-11 | Real-device matrix | ❌ | None | iOS + Android versions; AirPods, Pixel Buds, Ray-Ban Meta, car, Quest 3 browser, Echo Dot/Show. | P1 | M |
| QA-12 | Security review | ❌ | Self-review only | External review of RLS/RPC/storage/Device API/Alexa; dependency audit; secret scan. | P1 | M |
| QA-13 | Lint / format | ❌ | No ESLint/Prettier config in repo | Shared config + CI step. | P1 | S |

### 2.12 Web properties (WEB)

| ID | Item | Status | Evidence | Done means | Pri | Eff |
| --- | --- | --- | --- | --- | --- | --- |
| WEB-1 | Landing, `/listen`, `/b/[id]`, `/u/[handle]`, `/link` | ✅ | `apps/web/app/**` | Cache strategy (PI-9). | — | — |
| WEB-2 | Support, guidelines, DMCA, contact, deletion pages | ❌ | Only `/privacy`, `/terms` | Published pages + working mailboxes. | P0 | S |
| WEB-3 | Report from the share page | 🟡 | Signed-in people can report pods and profiles, and block named or anonymous posters, from the ⋯ menu on the feed, pod pages and profiles; `/account/blocked` lists and undoes blocks. Logged-out visitors are asked to log in. | Logged-out reporting (CAPTCHA) for blurbs and profiles. | P1 | S |
| WEB-4 | Store badges / app-open smart banner | ❌ | `poddn://` link only | Banner + links once listings exist. | P1 | S |
| WEB-5 | Avatars on web | ❌ | `Visuals.Avatar` renders initials only | Render `avatar_url`. | P1 | S |
| WEB-6 | Web account management | ❌ | Sign-in only inside `/link` | Delete-account / export page reachable without the app. | P1 | M |

### 2.13 Monetization hooks (MN, v3, notes only)

| ID | What the schema must leave room for | Today | Pri |
| --- | --- | --- | --- |
| MN-1 | `visibility` gains `subscribers`; **all reads already funnel through `can_view_blurb` / `can_view_blurb_id`**, so gating is one change. Gated audio needs signed URLs (the `audio` bucket is public). | Ready for logic; storage not | P2 |
| MN-2 | Limits as data: 15-minute cap and 30 posts/hour are literals in `create_blurb` (`functions.sql:288,302`) → read from a plan/entitlement table. | Hardcoded | P2 |
| MN-3 | `subscriptions`/`entitlements` tables + store-billing webhook (RevenueCat/Stripe). Apple 3.1.1 requires IAP for digital subscriptions. | Absent | P2 |
| MN-4 | Creator payouts need a ledger, KYC (Stripe Connect), and trustworthy listen counts, so B6 must be fixed first. | Blocked by B6 | P2 |
| MN-5 | Sponsored topics/ads: `topics.sponsor_id`, a fourth pool in `mix_feed`, spoken/visual "Sponsored" disclosure in glance cards and narrator. | Mixer is extensible | P2 |
| MN-6 | Keep `impressions` separate from `listens`; keep `shares`/`listens` append-only for audit. | Partly | P2 |

---

## 3. Phased build plan

Sequencing logic: stand up an environment first (everything else needs a place to run), then make
the system safe to hand to strangers, then make it publishable, then grow it.

### Phase 0 — "safe alpha" (P0)

| WP | Package | Contents (IDs) | Depends on | Effort |
| --- | --- | --- | --- | --- |
| WP-0.1 | **Environments, accounts and secrets** | PI-1, PI-2, PI-3 (SMTP, template, redirects), PI-9 (project, domain, headers), PI-10 (EAS init, dev/internal builds), PI-12, PI-13, PI-15, PI-16, LG-13. Output: staging + prod stood up, a written env matrix, working OTP email, `supabase config push` in repo. | — | L |
| WP-0.2 | **Identity hardening** | ACC-7, ACC-8, ACC-10 (B4, B5), ACC-11 (B9), ACC-12, ACC-13, ACC-17 (B1), ACC-21 (age gate), ACC-2, ACC-3. New migration: server-set `onboarded_at`, handle-change caps, previous-owner-only hold, offensive/blocklist function, `avatar_url` constraint (B7), rate limiter on `check_handle`. | WP-0.1 | M |
| WP-0.3 | **Abuse and integrity** | TS-9 (`enforce_rate_limit` helper + coverage), TS-10/LI-11 (B6: validated listen/share events, device key, idempotency), DV-8 (edge rules), CR-8 (orphan GC, quotas), OB-8 caps, PI-4 cleanup. | WP-0.1 | M |
| WP-0.4 | **Minimum viable T&S** | TS-5 (fail-closed + text-field screening + user notice), TS-12 (B2, B3), TS-8 (suspension), TS-6 minimum (role, queue, `mod_*` RPCs, OB-9 audit log), TS-1/2/3 + SO-17 (full reason list, comment/profile reports, block/unblock/list, block anonymous author), TS-11, SO-5 (comment moderation + limits), CR-12. | WP-0.1, WP-0.2 | L |
| WP-0.5 | **Observability and ops basics** | OB-1, OB-2, OB-4, OB-6 (minimum runbooks), OB-7 (support mailbox), OB-9, OB-8. | WP-0.1 | M |
| WP-0.6 | **Legal minimum** | LG-1, LG-2, LG-3, LG-4, LG-6, WEB-2, ACC-21 copy. Counsel review is the long pole: start day 1. | — | M (calendar-bound) |
| WP-0.7 | **Reliable posting and states** | CR-6 (stable id, retry, progress, no duplicates), LI-5 + QA-5 (error/offline/empty states, global error boundary), CR-12, DI-6 decision (seed strategy). | — | M |

**Phase 0 exit gate:** a stranger can install an internal build, sign up with a delivered code,
choose a valid username, record on flaky wifi, see their post go live, report/block someone, and
a named moderator can remove content within the SLA; crashes and queue stalls page someone;
privacy and terms are real; spend caps are on.

### Phase 1 — "publishable" (P1)

| WP | Package | Contents (IDs) | Effort |
| --- | --- | --- | --- |
| WP-1.1 | **Account lifecycle** | ACC-19 deletion (+ web page), ACC-20 export, ACC-18 session hardening, ACC-5 reviewer account, PI-6 backups/DR, LG-5 DSAR runbook. | L |
| WP-1.2 | **Full T&S operation** | TS-6 console, TS-7 appeals, TS-13 CSAM/legal-hold, TS-16/17, LG-7 DMCA, LG-8 DSA/OSA position, TS-14/15 checklists, OB-3 moderation metrics. | L |
| WP-1.3 | **Profile and social graph** | SO-2 lists, SO-7 reply paging, ACC-14 (image moderation, GC, web avatars), ACC-15 bio, WEB-5, TS-4 mute, DI-5 suggestions, ACC-22 onboarding. | M–L |
| WP-1.4 | **Notifications** | SO-11, SO-12, SO-13 (B11 fix), SO-14, SO-15, SO-16, CR-9 states, EAS push credentials. | M |
| WP-1.5 | **Feed and discovery** | LI-1, LI-2 staged distribution, LI-3 scalability, LI-4, DI-1, DI-2, DI-4, DI-7, LI-15, PI-7. | L |
| WP-1.6 | **Playback robustness** | LI-7, LI-8, LI-9 (B12), LI-12, CR-3/4/5, CR-7 (offline queue + drafts), CR-10, CR-11, CR-17. | L |
| WP-1.7 | **Store submission** | PI-10 (store), PI-11 (B15), SO-10 (B14), LG-9..LG-12, LG-15, WEB-4, TestFlight + Play closed test, review notes. | M |
| WP-1.8 | **Alexa and devices** | DV-5, DV-6, DV-7, DV-9, DV-1, DV-2, DV-10. | M–L |
| WP-1.9 | **Quality and release engineering** | QA-1..3, QA-6..13, PI-14, OB-5, OB-10, OB-11, PI-8. | L |

**Phase 1 exit gate:** TestFlight + Play closed test clean for two weeks; Apple 1.2 / Play UGC /
Alexa checklists signed off; load test meets the agreed targets; DR restore drilled; a moderator
has actioned a week of real reports inside the SLA.

### Phase 2 — "grow" (P2)

Sign in with Apple/Google (ACC-4) · mentions (CR-14) · collections (SO-4) · comment threads
(SO-6) · links on profiles · transcript correction (CR-13) · audiogram sharing (SO-9) · CarPlay /
Android Auto (LI-10) · offline listening · sleep timer · followers-only posts (CR-16) · localization
(QA-4) · email digests/invites · live rooms, Siri/Google intents, Meta toolkit, Android XR (v2
roadmap) · monetization schema (MN-1..6) · reporter feedback and transparency report · verified
program · data warehouse.

---

## 4. Go / no-go checklists

**Before inviting anyone (P0):** staging and prod exist and are isolated · OTP email delivers
to Gmail/iCloud/Outlook · age gate · real privacy/terms/guidelines linked in-app · moderation
fails closed · a moderator can remove content and suspend an account (audited) · report, block,
unblock work on blurbs, comments, profiles · rate limits and forged-listen protection · spend
caps · Sentry + alerts + a named on-call · backups enabled · no demo data in prod.

**Before public launch (P1):** account deletion + export · Apple 1.2 and Play UGC verified by
reviewer walkthrough · privacy labels/manifest/Data Safety filed · store listings approved ·
Alexa certified · universal links verified from a store build · real-device matrix passed ·
load test passed · DSA/OSA position decided · CSAM runbook rehearsed.

---

## 5. Open questions for the product owner

**Product and policy**
1. **Launch geography and languages?** (Drives GDPR/DSA/UK OSA scope, Alexa locales, FTS config, i18n.)
2. **Minimum age: 13+, 16+, or 18+?** (COPPA vs GDPR-K; store age rating; whether anonymous posting needs a higher bar.)
3. **Anonymous mode:** keep it at launch? If yes, allowed for brand-new accounts? daily cap? and are you willing to state that moderators and law enforcement can see the author (the recorder copy already does)?
4. **Who moderates, and what is the SLA?** (24h is the Apple expectation.) Staff, contractors, or a vendor? Who is the on-call for CSAM/legal escalations?
5. **Appeals:** required at launch or P1? Who reviews?
6. **Public follower/following lists, or private?**
7. **Followers-only posts and collections:** in v1 or cut from the docs?
8. **Mentions and hashtags:** wanted at all (topics-only is simpler and moderation-friendlier)?
9. **Cold start:** invite-only waves, seeded editorial voices, or open? Will synthetic demo voices be removed from production?
10. **Profile links, verified badges:** policy and who grants them?

**Business and legal**
11. **`poddn.com` is owned. Is "Poddn" trademark-cleared?** (Also the Alexa invocation "podden".)
12. **Legal entity, developer accounts and who holds them** (Apple, Google, Amazon, Supabase, OpenAI, Anthropic)?
13. **Budget ceilings** for OpenAI / Anthropic / storage + egress per month, and the DAU you plan to survive in month 1.
14. **Analytics:** which tool, and are you comfortable with EU consent banners if events go beyond essential?
15. **Retention:** how long do we keep removed content, reports, logs, and deleted-account backups? (Drives the deletion job and the privacy policy.)
16. **Voice and biometrics:** voices are identifying. Do you want an explicit "your voice can identify you" notice, watermarking, and a ToS clause against voice cloning?

**Technical decisions**
17. **Alexa linking:** keep the spoken 6-digit code (simple, possibly rejected) or build OAuth account linking (certified path, more work)?
18. **Sign in with Apple/Google at launch?** (Only required if any third-party login ships.)
19. **Region and plan** for Supabase/Vercel/Railway (latency to Alexa's response budget, data residency).
20. **Meta glasses scope for v1:** Bluetooth media controls only, or invest early in the Wearables toolkit?
21. **iPad:** support (needs layouts and screenshots) or `supportsTablet: false`?
22. **Background recording:** allow it (needs Android foreground service and review justification) or stop on background?

---

## Appendix A — Username spec (as built, plus what to add)

Built (`supabase/migrations/20261202000001_usernames.sql`, `packages/core/src/handles.ts`): 3–24 `[a-z0-9_.]`, stored lowercase,
unique via `citext`, must contain a letter, no leading/trailing `.`/`_`, no `..`, reserved list
(+ `poddn*`/`podden*` prefixes and `official`/`support` suffixes), `check_handle` with suggestions,
7-day change limit after onboarding, `handle_history` (30-day hold, 90-day redirect), web 301.

Add (WP-0.2): offensive-word + leetspeak normalisation list; server-set `onboarded_at`;
change caps that also count pre-onboarding edits; hold released names for the previous owner only
and never redirect a name the target didn't legitimately hold; throttled `check_handle`;
neutral generated default (no email prefix); display-name/bio screening; reserved-word test that
fails CI when a new web/app route would be shadowed; optional spoken pronunciation field for
Alexa/glasses ("who is this" currently reads the handle).

## Appendix B — Environment and secrets matrix (to fill during WP-0.1)

| Secret / setting | Where it lives | Environments | Notes |
| --- | --- | --- | --- |
| `SUPABASE_URL`, anon/publishable key | Vercel (public), EAS env (`EXPO_PUBLIC_*`) | dev, staging, prod | Public by design |
| `SUPABASE_SERVICE_ROLE_KEY` | Vercel server env, Railway | staging, prod | Never `NEXT_PUBLIC_*` / `EXPO_PUBLIC_*`; rotate on staff change |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` | Railway | staging, prod (separate projects, spend caps) | Worker must refuse to start without OpenAI in prod |
| `ALEXA_SKILL_ID`, `ALEXA_VERIFY_SIGNATURE=true` | Vercel | staging (dev skill), prod (live skill) | |
| `APPLE_TEAM_ID`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE`, `ANDROID_CERT_SHA256` | Vercel | prod | AASA/assetlinks are `force-static`: redeploy after change |
| `EAS_PROJECT_ID`, APNs key, FCM v1 service account, signing keys | EAS | staging, prod | |
| `EXPO_ACCESS_TOKEN`, `PUSH_ENABLED` | Railway | prod | |
| SMTP credentials | Supabase Auth | staging, prod | Custom domain with SPF/DKIM/DMARC |
| Sentry DSNs, analytics keys | each app | per env | |
| CAPTCHA site/secret | Supabase Auth + clients | staging, prod | |

## Appendix C — Data-model changes implied by this scope

`profiles.status`, `profiles.role`, `profiles.birth_year`, `profiles.links`;
`reports.profile_id`, `reports.handled_by/handled_at/outcome`; `audit_log`; `appeals`;
`strikes`/`enforcement_actions`; `rate_limits`; `device_keys` (signed-out listeners); `app_config`;
`notification_prefs` (use `user_settings`); `blurbs.explicit`, `blurbs.review_state`
(`pending_review`); `follows`/`blocks` list RPCs; `account_deletion_requests`;
`data_export_requests`; `mod_*` RPCs; `legal_holds` + private evidence bucket;
later: `plans/entitlements/subscriptions`, `topics.sponsor_id`.

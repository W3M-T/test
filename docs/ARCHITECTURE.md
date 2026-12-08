# Architecture

```
                        ┌──────────────────────────── Supabase ────────────────────────────┐
  Expo app (iOS/Android)│  Auth (email code)   Postgres + RLS + RPCs   Storage   Realtime   │
  ─ glass feed          │        ▲                    ▲   ▲                ▲   ▲         ▲    │
  ─ recorder ───────────┼── upload raw ──────────────────────────────────►│uploads/      │    │
  ─ hands-free / voice  │        │                    │   │                │   │         │    │
  ─ AudioPlaylist ◄─────┼── get_feed / record_listen ─┘   │                │   │audio/   │    │
                        └─────────────────────────────────┼────────────────┼───┼─────────┼────┘
                                                          │ jobs queue     │   │ public  │
  Railway worker ──── claim_job ──────────────────────────┘                │   │ CDN     │
  ─ ffmpeg: −16 LUFS, trim, AAC 64k mono ◄── download raw ─────────────────┘   │         │
  ─ waveform peaks                         ── upload processed ────────────────┘         │
  ─ transcribe (timestamps) → title/topic → moderation → status=ready ──────────────────►┘ realtime
  ─ refresh_blurb_scores() every 5 min

  Vercel (Next.js)
  ─ /            marketing        ─ /listen   web + Quest VR listener (gamepad, keyboard)
  ─ /b/[id]      share page (OG)  ─ /@handle  profile          ─ /link  enter a device code
  ─ /api/v1/*    Device API (glasses companions, VR, integrations) — service role, device tokens
  ─ /api/alexa   Alexa custom skill (AudioPlayer streaming, voice intents, pairing)
```

## Packages

| Path | What | Deploys to |
| --- | --- | --- |
| `packages/core` | Types, ranking model, voice grammar, glance cards, pairing, demo data | (library) |
| `supabase/` | Migrations, RLS, RPCs, storage, tests against real Postgres | Supabase |
| `services/worker` | Audio pipeline + ranking cron | Railway (Docker) |
| `apps/web` | Site, web/VR listener, share pages, Device API, Alexa endpoint | Vercel |
| `apps/mobile` | Expo SDK 58 app | EAS Build / App Store / Play |
| `integrations/alexa` | Skill manifest + interaction model | Alexa Developer Console |

## Key flows

**Posting.** The app records AAC (mono, 44.1k) → uploads to `uploads/{uid}/{blurbId}.m4a` →
calls `create_blurb()` → the insert trigger enqueues a `process_audio` job → the worker
claims it (`FOR UPDATE SKIP LOCKED`), normalizes, transcribes, titles, moderates, uploads
`audio/blurbs/{id}.m4a`, and sets `status='ready'`. The author's app watches the row via
Realtime and flips "Processing…" to "Live".

**Listening.** `get_feed(mode, topic, limit, exclude)` returns `blurb_card` rows. The client
appends them to one `AudioPlaylist`, so lock-screen / Bluetooth next / previous move through
the feed. `record_listen()` is sent when a blurb ends or is skipped (unique listeners,
completion, replays, 5s de-dupe).

**Ranking.** See `docs/SCOPE.md#the-algorithm`. `refresh_blurb_scores()` runs every 5 minutes
from the worker. The TS reference implementation and the SQL are parity-tested.

**Devices.** `POST /api/v1/devices/pair/start` → 6-digit code (spoken by Alexa, shown on a
HUD or headset) → the user enters it in the app (Settings → Devices) or at `/link`
(`claim_device_link`) → the device polls `pair/poll` and receives a bearer token (only its
SHA-256 hash is stored). Alexa is recognised by its `userId` instead of polling.

**Notifications.** Likes, follows, comments, replies and moderation notices land in
`public.notifications` (the Inbox). The worker's push sender (`PUSH_ENABLED=true`) claims new
ones with `claim_push_batch()` and sends each to the person's phone app (Expo push) and to every
browser they turned notifications on in at poddn.com Settings (`web_push_subs`, standard Web Push
signed with the VAPID key pair WWTB also uses; `public/sw.js` shows them). Settings → "Send a
test" reaches every device. Email: anything still unread after 30 minutes goes into a digest
(`claim_email_digests()`, at most one per person every 6 hours, per-kind choices in
`settings.email`); the worker posts it to the web app's `/api/email/relay`, which sends it through
Resend with a signed one-click unsubscribe link (`/api/email/unsubscribe`). The phone app needs
Apple's push key (set up during the first iOS build) and, on Android, Firebase Cloud Messaging
credentials uploaded to EAS (see APP_STORE.md).

**WWTB link.** WWTB members sign in with their Poddn account, so `wwtb_me()` tells the site and
the app who is on the team: they get "WWTB dashboard" in the account menu (web) and in Settings
(web and app), which opens wwtb.poddn.com.

**Anonymous posts.** `author_id` is always stored (moderation, blocking), but every read RPC
masks it unless the viewer is the author. Anonymous posts never appear on profiles or in
Following.

## Environment variables

| Variable | Used by | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | worker, web (server) | |
| `SUPABASE_SERVICE_ROLE_KEY` | worker, web (server) | never shipped to clients |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | web (browser) | |
| `NEXT_PUBLIC_SITE_URL` | web | e.g. `https://poddn.com`, used for share links + Alexa audio URLs |
| `ALEXA_SKILL_ID` | web | rejects requests for other skills |
| `ALEXA_VERIFY_SIGNATURE` | web | `true` in production (required for certification) |
| `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY` | mobile | when unset the app runs in demo mode |
| `EXPO_PUBLIC_WEB_URL` | mobile | share links + `/link` |
| `OPENAI_API_KEY` | worker | transcription (timestamps), moderation, titles + topic suggestions; demo TTS |
| `ENRICH_MODEL` | worker | title/topic model, default `gpt-6-luna` (falls back to heuristics) |
| `WORKER_CONCURRENCY`, `RENDER_CONCURRENCY`, `POLL_INTERVAL_MS`, `SCORE_INTERVAL_MS` | worker | defaults 8 / 2 / 2000 / 300000 (pods and share videos run in separate lanes) |
| `PUSH_ENABLED` | worker | `true` in production: push to the phone app (Expo) and to browsers on poddn.com (Web Push, with `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`, shared with WWTB) |
| `EXPO_ACCESS_TOKEN` | worker (optional) | push notifications via Expo (only with enhanced push security) |
| `SITE_URL`, `EMAIL_RELAY_URL`, `EMAIL_DIGEST_INTERVAL_MS` | worker (optional) | email digests of unseen activity, sent through the web app's `/api/email/relay` (it holds `RESEND_API_KEY`); defaults `https://www.poddn.com`, `${SITE_URL}/api/email/relay`, 300000 |
| `NOTIFY_EMAIL_FROM` | web (optional) | sender for activity emails, default `Poddn <hello@poddn.com>` |
| `NEXT_PUBLIC_WWTB_URL` / `EXPO_PUBLIC_WWTB_URL` | web / mobile (optional) | the "WWTB dashboard" link team members see, default `https://wwtb.poddn.com` |

## Testing

- `npm test` — unit tests (core ranking/grammar/glance, worker pipeline, web API + Alexa)
- `npm run test:db` — applies all migrations to a throwaway Postgres 16 and runs `supabase/tests/*_test.sql`
- `npm run typecheck` — every workspace

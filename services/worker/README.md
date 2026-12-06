# @poddn/worker — audio pipeline + ranking (Railway)

One long-running Node 22 process that:

1. **Processes uploads.** Claims `process_audio` jobs from Postgres (`claim_job()` uses
   `FOR UPDATE SKIP LOCKED`, so you can run several replicas), then:
   download `uploads/{uid}/{id}.*` → trim leading/trailing silence → two-pass loudness
   normalize to **−16 LUFS / −1.5 dBTP** → mono 44.1 kHz AAC (`+faststart`) → 64 waveform
   bars → transcribe with **word timestamps** (captions; the transcript is saved on the row
   right away so retries never pay twice) → suggest title/topic if the author left them blank
   → **moderate transcript + caption + title** → only then upload to the public
   `audio/blurbs/{id}.m4a` and set `status = 'ready'`.
   Unreadable or silent uploads are marked `failed` without retrying; transient errors go
   back to the queue via `fail_job()` (3 attempts, quadratic backoff).
2. **Fails closed.** Anything moderation can't clear goes to the private `quarantine` bucket:
   severe categories ⇒ `removed`; flagged, no provider, provider down on the last attempt,
   nothing to screen, or over the AI budget ⇒ `held` for a moderator (`mod_held()`). Every
   automated decision is written to `mod_actions` and the author gets a `moderation`
   notification (`log_moderation_event()`).
3. **Screens text.** `moderate_comment` (every new comment; flagged ⇒ hidden) and
   `moderate_profile` (display name / bio changes; flagged field cleared). Comments stay up when
   no provider is configured — reports are the backstop.
4. **Moves audio for moderators.** `quarantine_audio` (a published blurb was removed) and
   `publish_audio` (a held blurb was approved / restored).
5. **Deletes.** `delete_audio` (author deleted a blurb) and `delete_account` (purges uploads,
   avatars and audio in both buckets, then deletes the auth user, which cascades every row).
6. **Refreshes ranking** every `SCORE_INTERVAL_MS` (`refresh_blurb_scores()` holds an advisory
   lock, so only one replica refreshes at a time).
7. **Sends push notifications** (optional, `PUSH_ENABLED=true`, via Expo). Batches are claimed
   with `claim_push_batch()` (SKIP LOCKED) and respect each user's push preferences.
8. **Caps AI spend.** Every paid call is recorded with `record_ai_usage()`; past
   `AI_DAILY_BUDGET_USD` paid calls stop and new blurbs are held.
9. Serves **`GET /health`** (runner, scoring, moderation and budget status as JSON); reports
   errors to Sentry when `SENTRY_DSN` is set.

| Step | Provider | When unavailable |
| --- | --- | --- |
| Transcription | OpenAI `whisper-1` (`verbose_json`, word + segment timestamps) | retried; on the last attempt the blurb is held |
| Moderation | OpenAI `omni-moderation-latest` | retried; then **held** (never published unscreened) |
| Title + topic | OpenAI GPT Luna (`ENRICH_MODEL`, default `gpt-6-luna`), Responses API with strict JSON output | keyword heuristics |
| WWTB topic summary (`wwtb_summary` jobs, the team board at wwtb.poddn.com) | Same key and model (`WWTB_SUMMARY_MODEL` to change it); reads the topic's link safely (public http/https only, 5 s, 200 KB, text) | retried 3 times; then the card shows "Summary unavailable" with Retry |

`whisper-1` is used because it's the transcription model that returns **word-level**
timestamps; the newer `gpt-*-transcribe` models only return text or coarse diarized
segments. Words are aligned back onto the punctuated transcript to make caption lines.

Moderation only **removes** automatically for `sexual/minors`, `hate/threatening`,
`harassment/threatening`, `self-harm/instructions`, `illicit/violent`. Anything else that's
flagged is **held** for a human. Someone talking about their own struggles is not removed.
See [`docs/RUNBOOKS.md`](../../docs/RUNBOOKS.md) for the moderator workflow.

## Run locally

```bash
cp services/worker/.env.example services/worker/.env   # fill in SUPABASE_URL + key
set -a; source services/worker/.env; set +a
npm run dev -w @poddn/worker        # tsup --watch, restarts on change
npm test -w @poddn/worker           # uses the local ffmpeg
```

Requires `ffmpeg` + `ffprobe` on `PATH` (the Docker image installs them).

## Deploy to Railway

1. New service → **Deploy from GitHub repo** → this repo. Leave **Root Directory empty**
   (the build needs `packages/core`).
2. Service **Settings → Config-as-code → Railway config file**: `/services/worker/railway.json`.
   That selects `services/worker/Dockerfile`, the `/health` healthcheck, restart-on-failure,
   and watch paths so only worker/core changes redeploy it.
3. **Variables**: at least `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`; add
   `OPENAI_API_KEY` (required in practice: without it every blurb is held; it also writes
   titles); optionally `ENRICH_MODEL`, `AI_DAILY_BUDGET_USD` and `SENTRY_DSN`
   (full list in `.env.example`). Railway provides `PORT`.
4. Scale with replicas, `WORKER_CONCURRENCY` (pods lane, default 8) or `RENDER_CONCURRENCY`
   (share-video lane, default 2); jobs never double-process. Renders have their own lane, so new
   pods never wait behind them.

Build the image yourself: `docker build -f services/worker/Dockerfile -t poddn-worker .`
(from the repo root).

## Demo content

```bash
# Synthesizes the 12 demo blurbs with OpenAI TTS, runs them through this pipeline,
# and writes apps/{mobile/assets,web/public}/demo/NN.m4a + packages/core/src/demo-media.json
OPENAI_API_KEY=... npm run demo:audio -w @poddn/worker   # --only 01,02  --force

# Seeds a real Supabase project with the demo voices, audio, follows and scores
SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... npm run seed:demo -w @poddn/worker
```

Behind an HTTPS proxy (e.g. a sandbox), Node's `fetch` needs `NODE_USE_ENV_PROXY=1`.
Scripts are bundled with tsup before running (`scripts/run.mjs`), because `@poddn/core`
ships TypeScript source.

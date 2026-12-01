# @poddn/worker — audio pipeline + ranking (Railway)

One long-running Node 22 process that:

1. **Processes uploads.** Claims `process_audio` jobs from Postgres (`claim_job()` uses
   `FOR UPDATE SKIP LOCKED`, so you can run several replicas), then:
   download `uploads/{uid}/{id}.*` → trim leading/trailing silence → two-pass loudness
   normalize to **−16 LUFS / −1.5 dBTP** → mono 44.1 kHz AAC (`+faststart`) → 64 waveform
   bars → upload `audio/blurbs/{id}.m4a` → transcribe with **word timestamps** (captions)
   → moderate → suggest title/topic if the author left them blank → `status = 'ready'`.
   Unreadable or silent uploads are marked `failed` without retrying; transient errors go
   back to the queue via `fail_job()` (3 attempts, quadratic backoff).
2. **Cleans up deletions** (`delete_audio` jobs).
3. **Refreshes ranking** every `SCORE_INTERVAL_MS` (`refresh_blurb_scores()`).
4. **Sends push notifications** (optional, `PUSH_ENABLED=true`, via Expo).
5. Serves **`GET /health`** (runner, scoring and AI status as JSON).

| Step | Provider | Fallback when unavailable |
| --- | --- | --- |
| Transcription | OpenAI `whisper-1` (`verbose_json`, word + segment timestamps) | publish without captions |
| Moderation | OpenAI `omni-moderation-latest` | publish, flagged for review |
| Title + topic | Claude (`CLAUDE_MODEL`, default `claude-haiku-5-5`), structured JSON output | keyword heuristics |

`whisper-1` is used because it's the transcription model that returns **word-level**
timestamps; the newer `gpt-*-transcribe` models only return text or coarse diarized
segments. Words are aligned back onto the punctuated transcript to make caption lines.

Moderation only **removes** automatically for `sexual/minors`, `hate/threatening`,
`harassment/threatening`, `self-harm/instructions`, `illicit/violent`. Everything else is
recorded in `blurbs.moderation` for review. Someone talking about their own struggles
is not removed.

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
   `OPENAI_API_KEY` and `ANTHROPIC_API_KEY` for captions, moderation and titles
   (full list in `.env.example`). Railway provides `PORT`.
4. Scale with replicas or `WORKER_CONCURRENCY`; jobs never double-process.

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

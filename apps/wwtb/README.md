# WWTB — What We Talkn About

A private weekly topic board for the podcast team, served at **wwtb.poddn.com**. It is a separate
app from poddn.com: its own Vercel project, its own Supabase database, its own sign-in. The brief is
[`docs/wwtb/SPEC.md`](../../docs/wwtb/SPEC.md); the approved screens are in
[`docs/wwtb/design/`](../../docs/wwtb/design/).

- Next.js 16 (App Router), server components and server actions, no client-side data fetching
  except a 10-second refresh while the board is open.
- Postgres through `pg` (production) or PGlite, an in-process Postgres (tests and local dev). Both
  run the same SQL migrations in `supabase/migrations/`.
- Every table has row-level security enabled with no policies, so Supabase's public API keys can
  read nothing. Only server code talks to the database.
- No analytics, no third-party scripts. The font (Plus Jakarta Sans) is self-hosted by `next/font`.

## Environment variables

All are server-only. None is exposed to the browser. See [`.env.example`](.env.example).

| Variable | Needed | What it is |
| --- | --- | --- |
| `BOARD_TZ` | yes | `America/Chicago`. Every time shown or computed is in this zone. |
| `SESSION_SECRET` | yes | Random, 32+ characters. Keys the session-token and throttling hashes. Changing it signs everyone out. |
| `CODE_PEPPER` | yes | Random, 32+ characters. Keys the access-code hashes (HMAC-SHA-256). Changing it invalidates every code. |
| `DATABASE_URL` | yes | Production: the Supabase **connection pooler** URL. Local: `pglite:./.data/dev` or `pglite:memory`. |
| `DATABASE_CA_CERT` | no | Supabase's CA certificate (PEM). When set, the database TLS certificate is verified against it. |
| `AI_PROVIDER` | no | `openai`, `fake` (canned text, no network) or `fake-fail` (always fails). Unset: OpenAI if `OPENAI_API_KEY` is set, else fake (never fake on Vercel). |
| `OPENAI_API_KEY` | prod | A key used only by this app. Only titles, descriptions and link text are sent, never names or emails. |
| `OPENAI_MODEL` | no | Defaults to `gpt-4o-mini`. |
| `CRON_SECRET` | prod | Random, 32+ characters. Vercel sends it to `/api/cron/daily`. |
| `ADMIN_EMAIL` | once | Read only by `npm run seed:admin`. Not needed by the running app. Never commit it. |
| `WWTB_FAKE_CLOCK_FILE`, `LINK_FETCH` | tests | Test switches (a file holding a fake time; `LINK_FETCH=off`). The fake clock is ignored on Vercel. |

Generate secrets with `openssl rand -base64 48`.

## Local development

From the repository root (Node 22+):

```bash
npm ci
cp apps/wwtb/.env.example apps/wwtb/.env.local   # then fill SESSION_SECRET and CODE_PEPPER
npm run seed:admin -w apps/wwtb                   # creates the roster, prints the admin code once
npm run dev -w apps/wwtb                          # http://localhost:3100
```

`DATABASE_URL=pglite:./.data/dev` keeps a local database in `apps/wwtb/.data/` (git-ignored) and
applies migrations automatically. Stop the dev server before running the seed script (PGlite allows
one process at a time).

## Tests

```bash
npm test -w apps/wwtb            # unit + integration tests (vitest, PGlite, fake clock, fake AI)
npm run test:e2e -w apps/wwtb    # builds, starts the app, HTTP checks + a full week through Chromium
npm run lint -w apps/wwtb
npm run typecheck -w apps/wwtb
npm run build -w apps/wwtb
```

`npm test` also runs the selection-cap concurrency test against a throwaway real Postgres server
when the Postgres binaries are installed (CI installs Postgres 16), in addition to PGlite.
`test:e2e` needs Playwright and Chromium (preinstalled in the cloud dev container); it is not part of
the repository CI. Screenshots land in `e2e/.artifacts/`.

| Acceptance check (SPEC.md) | Covered by |
| --- | --- |
| 1 Signed out sees only the sign-in form | `e2e` "signed out: every path…" |
| 2 Identical error; sixth failure refused | `test/auth.test.ts`, `e2e` "signed-out screens" |
| 3 No code or hash in pages, responses, build | `e2e` "no access code or code hash…", `test/auth.test.ts` |
| 4 11:59:59 PM accepted, 12:00:00 AM refused (stale tab) | `test/topics.test.ts`, `e2e` "cutoff…" |
| 5 DST start and end weeks | `test/time.test.ts` |
| 6 Simultaneous selects leave exactly five | `test/selections.test.ts` (PGlite + real Postgres), `e2e` "locked…" |
| 7 AI failing: topics save, unavailable, selectable | `test/summary.test.ts` |
| 8 `javascript:` rejected; private address never fetched, incl. redirect | `test/links.test.ts`, `e2e` (javascript: in the form) |
| 9 Rotate signs the person out everywhere | `test/auth.test.ts`, `e2e` "rotating a code…" |
| 10 `noindex`, `no-referrer`, robots.txt | `e2e` "headers…" |
| 11 Dry-run week through the UI | `e2e` "UI dry run" |

## How it works

- **Week cycle** (`lib/time.ts`, `lib/weeks.ts`): for a Monday show, open from Tuesday 12:00 AM,
  lock at Saturday 12:00:00 AM (Friday 11:59:59 PM is the last accepted second), show at 5:30 PM,
  next board at Tuesday 12:00 AM. Each instant is computed from Central wall-clock time for that
  date and stored in UTC. Status is decided from the stored times on every request; the next week is
  created on first visit after rollover, so no job is needed.
- **Access** (`lib/auth.ts`, `lib/codes.ts`): email + 10-character Crockford code; only an HMAC of the
  code is stored; constant-time compare; identical error for a wrong email or code; 5 failures per
  email per 15 minutes and 20 per IP per hour, then a cooldown. Sessions are random tokens stored
  hashed, 30 days sliding, in an `HttpOnly; Secure; SameSite=Lax` cookie. Rotating a code,
  deactivating a member or changing their email revokes their sessions.
- **Changes** are server actions (POST), checked for same origin and authorized from the session.
  The submitter is always taken from the session.
- **Five picks** (`lib/selections.ts`): each select locks the week row (`SELECT … FOR UPDATE`) and
  counts inside the transaction; positions 1–5 are also unique in the schema.
- **AI summaries** (`lib/summary/`): saved as "Summarizing…", written after the response
  (`after()`), up to 3 retries, then "Summary unavailable" with Retry; at most 10 runs per topic.
  Untrusted text goes to the model as JSON data with instructions to ignore embedded instructions.
- **Link reading** (`lib/safe-fetch.ts`): http/https only, private/loopback/link-local addresses
  refused for IP literals and for DNS answers (checked inside the socket lookup, so it holds across
  redirects and DNS rebinding), 5 redirects max, 5 s, 200 KB, text only.
- **Daily cron** (`vercel.json` → `/api/cron/daily`): a query to keep the free database awake and a
  retry of failed summaries.
- **Headers**: CSP with a per-request nonce, HSTS, `X-Robots-Tag: noindex, nofollow`,
  `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, `X-Frame-Options: DENY`; robots.txt
  disallows everything; no sitemap or social preview tags.

## Owner setup steps (in order)

Nothing below has been done. Each step needs the owner.

1. **Supabase.** Create a new Supabase project for WWTB (separate from poddn.com). Run the migrations:
   either paste `apps/wwtb/supabase/migrations/0001_init.sql` into the SQL editor and run it, or from
   your machine run
   `DATABASE_URL='<pooler URL>' npm run db:migrate -w apps/wwtb`.
   Use the **connection pooler** URL (Project Settings → Database → Connection string → Transaction
   pooler) as `DATABASE_URL`.
2. **Vercel.** Create a new Vercel project from this repository with **Root Directory `apps/wwtb`**
   (framework Next.js; the install runs at the repo root through npm workspaces).
3. **Environment variables** (Vercel → Settings → Environment Variables, Production):
   `BOARD_TZ=America/Chicago`; `SESSION_SECRET` and `CODE_PEPPER` (generate each with
   `openssl rand -base64 48`); `DATABASE_URL` (pooler URL); `AI_PROVIDER=openai`; a **separate**
   `OPENAI_API_KEY` used only by WWTB; `CRON_SECRET` (`openssl rand -hex 32`). Optionally
   `DATABASE_CA_CERT`. Deploy.
4. **Domain.** In the Vercel project add `wwtb.poddn.com`. At GoDaddy (DNS for poddn.com) add one
   record: type **CNAME**, name **wwtb**, value **the target Vercel shows** (normally
   `cname.vercel-dns.com`). Wait for Vercel to show the domain as valid.
5. **Seed the admin.** On your own machine, from the repo root, with the production values:
   `DATABASE_URL='<pooler URL>' CODE_PEPPER='<same pepper as Vercel>' ADMIN_EMAIL='<your email>' npm run seed:admin -w apps/wwtb`.
   It creates Jonathan (admin) and the roster names (Jason, Jayce, Darris, Jay J) without emails, and
   prints the admin's first code **once**. If it is ever lost, run it again with `-- --rotate`.
6. **Sign in** at https://wwtb.poddn.com with your email and that code.
7. **Add the three missing emails** in Admin → Roster → Edit for Jason, Jayce and Darris. (Jay J stays
   without a code until it is settled whether he is "Jay Henry"; Edit also changes names.)
8. **Generate and send codes.** Click Generate code on each row, copy the code shown once, and send
   it to that person privately. A lost code is replaced with Rotate.

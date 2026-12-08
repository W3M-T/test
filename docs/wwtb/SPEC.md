# WWTB — What We Talkn About: scope and build brief

WWTB is a private weekly topic board for a five-person podcast team, served at **wwtb.poddn.com**. The team collects topics all week, reads an AI summary of each, and picks the final five for the Monday show. It is a **separate app** from poddn.com: its own Vercel project, its own database, its own login. WWTB stands for "What We Talkn About" (spelled that way on purpose).

> **Change of plan (decided after this brief was written): WWTB is part of Poddn, like the admin
> dashboard.** Same Supabase database, same Vercel project (wwtb.poddn.com is a second domain on it),
> same Railway worker, and people sign in with their **Poddn accounts**. That replaces, below: the
> separate Vercel project and database, the email + access-code sign-in (codes, code rotation,
> sign-in throttling, the seed script and `ADMIN_EMAIL`), and the daily cron. The admin links each
> roster row to a Poddn account instead of sending codes; unlinking or deactivating removes access at
> once. Everything else in this brief stands. See [`README.md`](README.md) for how it is built.

This file is the build brief. The screens are in [`design/`](design/) (screenshots as `.jpg`, source as `.dc.html`, stylesheet as `wwtb-design.css`). Read both before writing code.

## Decisions already made

| Topic | Decision |
| --- | --- |
| Time zone | Central Time, `America/Chicago`, daylight saving handled. Every time the app shows or computes is Central. |
| Admin | **Jonathan** is the admin and the moderator (one role). He sends everyone's codes. His sign-in email is supplied at deploy time as `ADMIN_EMAIL` and is **never committed**. |
| After sign-in | Signing in at wwtb.poddn.com lands every member on the Board. The admin sees an Admin tab beside it. There is no link, shared login or shared session with poddn.com. |
| Roster | Jonathan (admin), Jason, Jayce, Darris, Jay J. Emails for Jason, Jayce and Darris are not known yet, so the admin adds or edits them in the Admin screen. Jay J has no code until it is settled whether he is "Jay Henry". |
| Roles and tasks | The team wants to assign roles and tasks **later**. v1 stores a `role` on each member (`admin` or `member`) so this can grow, and builds no task screens. |
| Current events | Happen in person at 5:00 PM Monday. The app has no section, field or slot for them. |
| Notifications | None. Email is a sign-in identifier only. |
| Look | The Poddn brand: black glass, cyan-to-blue gradient, Plus Jakarta Sans, the Poddn mark. See `design/`. |

## Weekly cycle (all Central Time)

1. **Open**: Tuesday 12:00 AM to Friday 11:59 PM. Members add, edit and withdraw their own topics.
2. **Locked**: Friday 11:59:59 PM is the last accepted second. From Saturday 12:00:00 AM topics are read-only for members and selecting is open.
3. **Show**: Monday 5:30 PM. Selecting continues until the show.
4. **Archived**: after the show the board becomes read-only under Past weeks and a new board opens Tuesday 12:00 AM (sooner if an admin rolls it).

Lock, show and rollover times are stored in UTC per week and **computed from local Central time for that week**, so Friday 11:59 PM and Monday 5:30 PM stay right across the daylight-saving weekends. Cutoff and rollover are decided from stored timestamps on each request; no job has to run for correctness.

## Access: email + code

There is no open signup. Sign-in needs an email and a personal access code that **both match one active roster row**.

- **Codes**: 10 characters from the Crockford base32 alphabet (no I, L, O, U), shown as `K7Q2M-9XD4R`. The admin clicks Generate (or Rotate) next to a name and sees the code **once**. A lost code is replaced by Rotate, never looked up.
- **Storage**: only an HMAC-SHA-256 of the code, keyed with the server secret `CODE_PEPPER`. Constant-time comparison. The plain code is never in page source, scripts, URLs, cookies or logs.
- **Sessions**: a successful sign-in sets an `HttpOnly`, `Secure`, `SameSite=Lax` cookie holding a random token (stored hashed, 30 days, sliding). Rotating a code or deactivating a member revokes that person's sessions at once.
- **Errors**: a wrong email and a wrong code give the identical message: "That email and code don't match. Check both and try again."
- **Throttling**: 5 failed tries per email per 15 minutes and 20 per IP per hour, then a cooldown (same generic message plus a short wait notice that leaks nothing).
- **Attribution**: the server takes the submitter from the session on every submit, edit, select and reorder. No form ever sends a name or ID.
- **First admin**: a one-time script (`ADMIN_EMAIL` env var) creates the admin row and prints the first code once.
- **Direct link only**: not linked from poddn.com, `noindex`, and signed-out visitors see only the sign-in form on every path. The URL is not a secret (certificate logs list the subdomain); the email and code are the lock.

## Submitting a topic

Any signed-in member, from open until Friday 11:59 PM. The server rejects anything later, whatever the browser still shows.

| Field | Rule |
| --- | --- |
| Title | Required, up to 120 characters |
| Short description | Required, up to 500 characters |
| Link | Optional, one `http` or `https` address, up to 2,000 characters. Shown as the site name, opens in a new tab with `noopener noreferrer nofollow` |

- Up to **20 topics per person per week** (was 5; the team can put up as many as it likes, and thumbs-ups decide which five go first).
- Members edit or withdraw their own topics until the cutoff. An edit re-runs the AI summary and shows an "edited" mark with the time.
- After the cutoff only an admin can remove a topic, and the removal is logged.
- Every topic shows its submitter and the time added, in Central Time.
- All user text renders as plain text. No HTML.
- A form keeps what the member typed when a submit is refused.

## AI summary

Every new or edited topic gets a 2–3 sentence summary (about 60 words at most), stored with the topic and shown on its card.

- **Input**: title and description, plus the page text of the link when one is given. The link is read best-effort: 5 s timeout, text only, 200 KB cap, public http/https only, private and loopback addresses blocked **including after redirects**. If the page cannot be read the summary uses title and description and the card says "from description only" (shown only when a link existed but could not be read).
- **Output**: plain text, neutral: what the topic is, who is involved, and why it is in the news when the sources say so. No opinion, rating or recommendation.
- **Timing**: the topic saves instantly and shows "Summarizing…". The summary fills in within seconds, in the background.
- **Failure**: retry up to 3 times, then the card shows "Summary unavailable" with a Retry button. A missing summary never blocks submitting or selecting. At most 10 regenerations per topic.
- **Label**: every summary is tagged "AI summary".
- **Untrusted text**: titles, descriptions and fetched pages go to the model as quoted data, never as instructions. The result is stored and shown as plain text.
- **Provider**: OpenAI with its own `OPENAI_API_KEY`. Provide a `fake` provider (env switch) for tests and local development. Only title, description and link text go to the provider, never names or emails.

## Thumbs-ups and the top 5

While the board is open, any member can give any topic a thumbs-up (their own too), once each, and take it back. The count and who gave them show on the card.

- The open board lists topics by thumbs-ups, most first; ties go to the one added first. The five at the top carry a "Top 5 · N" badge, and the side panel (and the phone summary) shows **Top 5 so far**. Only topics with at least one thumbs-up count.
- Thumbs-ups close with submissions (Saturday 12:00 AM). After that the count is shown read-only.
- **Auto-fill**: when the board locks and nobody has picked yet, those five become the picks, in that order, and the room gets a line: "WWTB put the top thumbs-ups in the rundown: 1. …". Nothing runs on a schedule, so this happens on the first look after the lock (the board, or any select, deselect or reorder), once per week. Reopening the week clears it so it can run again at the new cutoff (existing picks are kept).
- Members can still deselect, swap and reorder the five as before.

## Selecting the five and the Rundown

Once the board locks any member can select. At most five.

- **Selection view**: the All topics list with a Select button per card. Selected cards are highlighted and numbered, a bar shows "3 of 5 selected", filters show all, selected only, or one person's. The button reads "Select", "Selected · N" or "Five already selected" (disabled).
- **Cap**: the server refuses a sixth ("Five already selected. Deselect one first.") inside a database transaction, so two people clicking at once cannot exceed five. Fewer than five is allowed.
- **Order**: picks are numbered in the order chosen. Up and down buttons reorder them. The Rundown follows that order.
- **Live**: the board polls every 10 seconds so every screen matches in the Monday meeting. No websockets.
- **Rundown**: for each of the five, position, title, submitter, AI summary and link. A Copy as text button gives a plain-text version. Large type, readable on a phone.
- **Audit**: every select, deselect and reorder is logged with who and when.
- Selection is read-only once the board archives.

## Screens

| Screen | Path | Who | What it shows |
| --- | --- | --- | --- |
| Sign in | `/` | Anyone | Email and code form, nothing else |
| Board | `/board` | Members | Status banner with countdown to the cutoff; Add topic while open; every topic with submitter and time; Select buttons once locked |
| Add a topic | `/board/new` | Members | The form above |
| Rundown | `/rundown` | Members | The five in order; Copy as text |
| Past weeks | `/past`, `/past/:week` | Members | Archived boards and their rundowns, read-only |
| Team chat | `/chat` | Members (admin can read) | One ongoing room, history kept: replies, reactions, photos, link previews, topic discussion, board activity, AI catch-up (added after v1; see README) |
| Settings | `/settings` | Members (admin: home screen only) | Add to home screen, push notifications per device (chat: all / replies / off; board updates), email (missed-chat digest, board updates) (added after v1; see README) |
| Admin | `/admin` | Admin | Roster, generate and rotate codes, edit name and email, add or deactivate a member, move a week's show date, reopen or close a week, remove a topic, audit log |

`design/` shows Sign in, Board (open), Add a topic, Board (selecting, interactive), Rundown, Past weeks, the laptop Board and Admin. It does **not** show: editing a topic, the admin's add-member and edit-email forms (the roster shows "[email needed]" placeholders), removing a topic, the audit log page, or empty states. Add those in the same style, using the same components.

Phone first (390 px), and the Board and Admin also have a laptop layout (1280 px). Touch targets are at least 44 px. Text meets 4.5:1 contrast.

## Hosting and data

- **App**: Next.js, same major version as `apps/web`. Read `apps/web/AGENTS.md` first: this Next.js has breaking changes, and the docs in `node_modules/next/dist/docs/` are the reference. Lives in `apps/wwtb`, deployed as its own Vercel project (root directory `apps/wwtb`). It shares no runtime code with `apps/web`: copy the design tokens, do not import from other workspaces.
- **Database**: its own Supabase project (Postgres). Migrations as SQL files in `apps/wwtb/supabase/migrations`. Row-level security on every table with **no policies**, so the public API keys read nothing. The app talks to Postgres only from server code. Choose the simplest access path that makes the five-pick transaction and local tests easy (for example node-postgres against the Supabase pooler URL, with PGlite for tests and local development running the same migrations).
- **Domain**: `wwtb.poddn.com`, one CNAME at GoDaddy pointing to Vercel.
- **Scheduling**: nothing needed for correctness. One daily cron route keeps the free-tier database awake and retries failed summaries.

Tables (adapt names and columns as needed):

- `members`: id, display name, email (unique, lowercase), code hash, role (`admin`|`member`), active flag, code issued time.
- `sessions`: token hash, member, expiry, revoked time.
- `weeks`: show time, lock time and rollover time (UTC), status, board time zone.
- `topics`: week, member, title, description, link, AI summary, summary status, summary note, created and edited times, withdrawn/removed marker.
- `selections`: week, topic, position 1 to 5, unique per week and per position.
- `events`: audit log of selections, edits, removals and code changes.
- `sign_in_attempts`: throttling counters.

Server-only environment variables, none public: `BOARD_TZ` (`America/Chicago`), `SESSION_SECRET`, `CODE_PEPPER`, `DATABASE_URL` (or the Supabase equivalents), `OPENAI_API_KEY`, `ADMIN_EMAIL`, and an AI provider switch. Document each in `apps/wwtb/README.md` and ship `.env.example` with no real values.

## Security

- Signed out sees nothing: every path returns the sign-in form, with no board name, topics, names, show time or roster in the page. The full name ("What We Talkn About") is for the team only; outside, the page is just "Sign in" and the tab and home-screen name is "WWTB".
- Headers: `X-Robots-Tag: noindex, nofollow`, `robots.txt` disallowing everything, no sitemap, no social preview tags, `Cache-Control: no-store` on signed-in pages, a Content Security Policy, HSTS, `Referrer-Policy: no-referrer`.
- Every change is a POST checked for same origin and authorized from the session.
- Links must be http or https (blocks `javascript:`).
- Secrets only in Vercel environment variables, server side.
- Residual risk, accepted: anyone holding both a person's email and code can sign in as them. Rotate is the remedy.

## Edge cases

| Situation | Behavior |
| --- | --- |
| Submit just before or after Friday 11:59 PM | Server clock decides. Accepted through 11:59:59 PM, refused from 12:00:00 AM Saturday with a clear message, even from a stale page. The form keeps the text |
| Daylight-saving weekend | Times computed from local time per week, so they stay right |
| Holiday or no show | Admin moves the show date; lock and rollover move with it; or closes the week early |
| Cutoff needs reopening | Admin reopens submissions until a chosen time; logged |
| Two people select at once | One transaction decides; the first five stand, the sixth gets "Five already selected" |
| AI is down or slow | Topic saves; summary retries, then shows Unavailable with Retry; selection unaffected |
| Link dead or paywalled | Summary from title and description, marked "from description only" |
| Code lost or leaked | Admin rotates it; old code and all sessions stop working at once |
| Jay J not settled | No code, cannot sign in; the board works for the others |
| Someone leaves | Admin deactivates; cannot sign in; past topics keep their name |
| Duplicate topics | All appear with submitters and times |
| Fewer than five topics | Select fewer; Rundown shows "3 of 5" |
| Week rolls over while a page is open | Next refresh shows the new board; unsent form text is kept |

## Not in v1

Current events; the AI ranking or picking topics (team thumbs-ups order the board and fill the five; the AI never does); comments and reactions on topics (the team chat, added later, has reactions); email or push notifications (added later in Settings); open signup and self-service recovery; carrying topics over; uploads and rich text; anything shared with poddn.com (no link, login or database); analytics and tracking scripts; task screens and role assignment beyond admin and member.

## Acceptance checks (write them as tests where possible)

1. Signed out, every path including `/board` and `/rundown` returns the sign-in form, and the page source holds no topic, name or time.
2. A wrong email and a wrong code return the identical message, and the sixth failed try in 15 minutes is refused.
3. A search of the built scripts, pages and responses finds no access code or code hash.
4. With a fake clock, a topic at 11:59:59 PM Friday is accepted and one at 12:00:00 AM Saturday is refused, including from a stale tab.
5. Lock and show times are correct in the weeks daylight saving starts and ends.
6. Two simultaneous selects on a fifth and a sixth topic leave exactly five selected.
7. With the AI provider failing, topics still save, show "Summary unavailable" and can be selected.
8. A `javascript:` link is rejected, and a link to a private address such as `127.0.0.1` is never fetched, including via redirect.
9. Rotating a code signs that person out on every device.
10. Responses carry `noindex` and `no-referrer`, and `robots.txt` disallows everything.
11. A dry-run week through the UI: submit, lock, select, rundown, archive, new board.

## Hard limits for this task

- Build **code only**. Do **not** create or change any Vercel project, Supabase project, DNS record or secret, and do not deploy. Those need the owner's go-ahead. End with the exact steps the owner must take, in order.
- Do not modify `apps/web`, `apps/mobile`, `services/*`, `packages/*` or the existing `supabase/` folder. The new app is self-contained in `apps/wwtb`.
- Never commit secrets, real email addresses or access codes. Use placeholders.
- No analytics, trackers or third-party scripts. The only external request from the browser is the Google Fonts stylesheet used by the design (self-hosting the font via `next/font` is preferred).

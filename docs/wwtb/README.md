# WWTB — What We Talkn About

A private weekly topic board for the Poddn podcast team at **wwtb.poddn.com**. It is part of Poddn,
the way the admin dashboard is: same Supabase database, same Vercel project, same Railway worker, and
the team signs in with their Poddn accounts.

| File | What it is |
| --- | --- |
| [`SPEC.md`](SPEC.md) | The scope and build brief: rules, screens, edge cases and acceptance checks (with the change of plan at the top). |
| [`design/`](design/) | The approved screens. `*.jpg` are screenshots, `*.dc.html` the design source, `wwtb-design.css` the stylesheet. |

## How it is built

| Piece | Where |
| --- | --- |
| Data and rules | `supabase/migrations/20261207000001_wwtb.sql`: a private `wwtb` schema (not exposed by the API; RLS on every table, no policies) and `public.wwtb_*` functions. Every call checks that the caller is an active roster member linked to their Poddn account, or a Poddn admin. The cutoff (Friday 11:59:59 PM accepted, Saturday 12:00:00 AM refused), the 20-topics cap, thumbs-ups and the auto-filled top five (`20261211000001_wwtb_votes.sql`), the five picks (one transaction with a row lock on the week), the weekly cycle in Central time (daylight saving included) and the audit log all live here. Nothing runs on a schedule: status comes from stored times on each call, and the next board is created on first visit. |
| Pages | `apps/web/app/wwtb/*` and `apps/web/components/wwtb/*`, client pages like `/admin` that call the RPCs as the signed-in person, polling every 10 s. `apps/web/proxy.ts` serves them on wwtb.poddn.com (every path there → `/wwtb/*`, with a nonce CSP, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, HSTS; robots.txt disallows everything). `/wwtb` 404s on poddn.com in production. |
| AI summaries | `services/worker/src/jobs/wwtbSummary.ts`: `wwtb_summary` jobs (queued by the database on add, edit and Retry), on the worker's OpenAI key, model (`WWTB_SUMMARY_MODEL`, default `ENRICH_MODEL`) and daily AI budget. Links are read safely (`src/wwtb/linkText.ts`: public http/https only, private addresses refused in the socket lookup so redirects and DNS rebinding are covered, 5 s, 200 KB, text only). Three retries, then "Summary unavailable" with Retry; at most 10 runs per topic. |
| Team chat | `/chat` (see below): `supabase/migrations/20261209000001_wwtb_chat.sql`, `apps/web/components/wwtb/Chat.tsx`, `apps/web/lib/wwtb/chat*.ts`, `services/worker/src/jobs/wwtbChat.ts`. |
| Tests | `supabase/tests/zz_wwtb_test.sql`, `zz_wwtb_x_chat_test.sql` and `wwtb_concurrency.sh` (`npm run test:db`), `apps/web/test/wwtb.test.tsx`, `wwtb-chat.test.ts`, `services/worker/test/wwtb.test.ts`, `wwtbChat.test.ts` (`npm test`). |

## Team chat

One ongoing room for the roster at **wwtb.poddn.com/chat**, with every message kept. It works much like a
group chat app: your messages sit on the right and the team's on the left, with names and colors.

- **Messages**: text up to 4,000 characters, emoji (picker in the composer), **replies** (quote the
  message; tap the quote to jump to it), **reactions** (8 quick ones) and **edit** your own. Enter sends
  on a laptop; on a phone, the send button does.
- **Delete**, the WhatsApp way: **Delete for everyone** (your own messages; the admin can remove
  anyone's, which goes in the audit log) leaves "You deleted this message" / "This message was deleted"
  in its place. **Delete for me** hides any message, deleted ones included, from your own view only, on
  all your devices.
- **Photos**: up to 4 per message. They are shrunk to 1600 px and re-encoded in the browser, which also
  strips location data, then stored in the private `wwtb-chat` bucket. Only the team can see them, through
  links that expire after an hour; a deleted message's photos can no longer be opened.
- **Links**: posted links are clickable, and the worker adds a preview card (title, description, site
  name; `wwtb_chat_link` jobs). No images from other sites are loaded.
- **Topics**: "Discuss in chat" on a board card starts a message about that topic. Board activity
  (a topic added, a new board, the week closed, reopened or moved) appears in the room as a short line.
- **Catch me up**: an AI summary of what was said since the last summary (or of the last 40 messages),
  posted into the room (`wwtb_chat_summary` jobs, on the worker's OpenAI key and daily AI budget; one at
  a time, 10 a day per person). The model gets first names, the messages and this week's topic titles:
  never emails.
- **Unread**: a "New messages" line where you left off, a count on the Chat tab, and "Seen by …" under
  your latest message.

The page checks for new messages every 4 seconds while it is open; the database returns whatever is new
or changed since the last look. Posting needs a roster row linked to your account; a Poddn admin without
one can read.

## Settings: home screen, push and email

**wwtb.poddn.com/settings** (account menu → Settings):

- **Add to home screen**: WWTB has a web app manifest (`/manifest.webmanifest`) and icons, so it installs
  like an app with an unread badge. Chrome, Edge and Android get an install button; iPhone, iPad and Mac
  Safari get the steps.
- **Push notifications**: turned on per device (the device list shows where it's on; remove any).
  Choose chat messages (all / replies to me / off) and board updates. Nobody is pushed about their own
  messages, or about chat while they have it open. On iPhone and iPad, push works once WWTB is on the
  home screen and opened from there. Standard Web Push: the service worker is `/sw.js`; the browser
  subscribes with the public VAPID key in `apps/web/lib/wwtb/pwa.ts` (or `NEXT_PUBLIC_WWTB_VAPID_PUBLIC_KEY`), and the worker signs with the
  matching `VAPID_PRIVATE_KEY` (`wwtb_notify` jobs). Only the browsers' own push services are accepted
  as endpoints.
- **Email** (to the account's address, through Resend, from `wwtb@poddn.com`): a missed-chat digest
  (off by default; after 15 minutes unread, at most once every 3 hours; `wwtb_email_chat` jobs) and
  board updates (on by default; a new board opens, the week is closed; `wwtb_email_board` jobs).
  The worker sends them through the web app (`POST /api/wwtb/email`), which uses the site's
  `RESEND_API_KEY` on Vercel; the worker proves itself with a token derived from the service key
  both already have. A `RESEND_API_KEY` on the worker makes it send directly instead.

Without the VAPID keys (push) or a Resend key on either side (email), those jobs finish without sending.

Who is who: the WWTB **admin** is any Poddn admin (`profiles.role = 'admin'`). The roster (Jonathan,
Jason, Jayce, Darris, Jay J) is seeded by name with no accounts linked.

## Shipping it

It ships like any other Poddn update: merge, and the migration, the worker and the web app go out
the usual way (`docs/DEPLOY.md`). No new projects, keys or settings.

The one new thing is the address:

1. In the existing Vercel project, add the domain **wwtb.poddn.com**.
2. At GoDaddy, add a **CNAME** record named **wwtb** pointing to the target Vercel shows (normally
   `cname.vercel-dns.com`).

Then, in the app: sign in at wwtb.poddn.com with your Poddn admin account and use **Link account** in
Admin to put people on the team (your own row first). That replaces sending access codes.

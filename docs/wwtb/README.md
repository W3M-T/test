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
| Data and rules | `supabase/migrations/20261207000001_wwtb.sql`: a private `wwtb` schema (not exposed by the API; RLS on every table, no policies) and `public.wwtb_*` functions. Every call checks that the caller is an active roster member linked to their Poddn account, or a Poddn admin. The cutoff (Friday 11:59:59 PM accepted, Saturday 12:00:00 AM refused), the 5-topics cap, the five picks (one transaction with a row lock on the week), the weekly cycle in Central time (daylight saving included) and the audit log all live here. Nothing runs on a schedule: status comes from stored times on each call, and the next board is created on first visit. |
| Pages | `apps/web/app/wwtb/*` and `apps/web/components/wwtb/*`, client pages like `/admin` that call the RPCs as the signed-in person, polling every 10 s. `apps/web/proxy.ts` serves them on wwtb.poddn.com (every path there → `/wwtb/*`, with a nonce CSP, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, HSTS; robots.txt disallows everything). `/wwtb` 404s on poddn.com in production. |
| AI summaries | `services/worker/src/jobs/wwtbSummary.ts`: `wwtb_summary` jobs (queued by the database on add, edit and Retry), on the worker's OpenAI key, model (`WWTB_SUMMARY_MODEL`, default `ENRICH_MODEL`) and daily AI budget. Links are read safely (`src/wwtb/linkText.ts`: public http/https only, private addresses refused in the socket lookup so redirects and DNS rebinding are covered, 5 s, 200 KB, text only). Three retries, then "Summary unavailable" with Retry; at most 10 runs per topic. |
| Tests | `supabase/tests/zz_wwtb_test.sql` and `wwtb_concurrency.sh` (`npm run test:db`), `apps/web/test/wwtb.test.tsx`, `services/worker/test/wwtb.test.ts` (`npm test`). |

Who is who: the WWTB **admin** is any Poddn admin (`profiles.role = 'admin'`). The roster (Jonathan,
Jason, Jayce, Darris, Jay J) is seeded by name with no accounts linked.

## Owner setup steps (in order)

1. **Database.** Apply the new migration to the Poddn Supabase project the usual way (it is in
   `supabase/migrations`, after the existing ones). No new project.
2. **Worker.** Deploy the worker on Railway as usual (same service; it now also handles
   `wwtb_summary` jobs). No new variables are required. Optionally set `WWTB_SUMMARY_MODEL`.
3. **Web.** Deploy apps/web as usual. In the existing Vercel project, add the domain
   **wwtb.poddn.com**.
4. **DNS.** At GoDaddy, add a **CNAME** record named **wwtb** pointing to the target Vercel shows for
   that domain (normally `cname.vercel-dns.com`).
   Nothing to change in Supabase Auth: Poddn's sign-in emails link to poddn.com, and the same
   account works on both hosts (each host keeps its own sign-in session).
5. **Sign in** at https://wwtb.poddn.com with your Poddn admin account. Open Admin and use
   **Link account** on your own row (Jonathan) with your Poddn email or @username.
6. **Team accounts.** Ask Jason, Jayce and Darris to sign up on poddn.com (if they haven't), then link
   each row to their Poddn email or @username. Jay J stays unlinked until it's settled whether he is
   "Jay Henry". They sign in at wwtb.poddn.com with their usual Poddn login.

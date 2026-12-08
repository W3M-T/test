# Deploy

Order matters: **Supabase → Railway → Vercel → Alexa → EAS**. Each step only needs the
outputs of the previous ones.

## 1. Supabase (database, auth, storage, realtime)

1. Create a project. Note the **Project URL**, **anon/publishable key** and **service role / secret key**.
2. Apply the schema:
   ```bash
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push            # runs supabase/migrations/* (schema, RPCs, RLS, buckets, realtime)
   ```
3. **Email (Resend).** The web app sends its own auth email (sign-up codes, password resets) through
   Resend's API (`RESEND_API_KEY` in Vercel); Supabase never emails web users.
   1. Resend → **Domains** → add `poddn.com` → add the DKIM (`resend._domainkey`), SPF/MX (`send`) and
      DMARC (`_dmarc`) records it shows at the DNS host (GoDaddy) → wait for **Verified**.
   2. Resend → **API keys** → create one with *sending* access → Vercel env `RESEND_API_KEY`.
   3. **Auth → Providers → Email**: enabled, **Confirm email on** (the emailed code confirms the account).
   4. Optional (mobile app, which still uses Supabase's email code): Resend → **Integrations → Supabase**,
      or **Auth → SMTP** by hand: `smtp.resend.com`, port `465`, user `resend`, password = the API key,
      sender `login@poddn.com`, name `Poddn`; and paste
      [`supabase/templates/sign_in_code.html`](../supabase/templates/sign_in_code.html) into **Auth → Email
      templates → Magic Link** and **Confirm signup**.
4. **Auth → URL configuration**: site URL `https://poddn.com`; redirect URLs `https://poddn.com/**`,
   `https://www.poddn.com/**`, `poddn://**`.
5. Optional demo content: `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run seed:demo -w @poddn/worker`.

## 2. Railway (worker)

See [`services/worker/README.md`](../services/worker/README.md). In short: new service from this
repo, **Root Directory empty**, config file `/services/worker/railway.json`, variables
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`
(optional `ENRICH_MODEL`, `PUSH_ENABLED=true`). Check `GET /health`.

## 3. Vercel (web, Device API, Alexa endpoint)

See [`apps/web/README.md`](../apps/web/README.md). Import the repo, **Root Directory `apps/web`**
(keep “include files outside the root directory” on), framework Next.js. Functions run in
`sfo1` (`apps/web/vercel.json`), next to the Supabase project in `us-west-1`: pages that read the
database on the server make several queries each, and every one would otherwise cross the country.
Variables:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | from step 1 |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | from step 1 (server only; required for sign-up, reset and username login) |
| `RESEND_API_KEY` | from step 3 (server only) |
| `NEXT_PUBLIC_SITE_URL` | `https://poddn.com` (must be https for Alexa audio) |
| `ALEXA_SKILL_ID` | from step 4 |
| `APPLE_TEAM_ID`, `ANDROID_CERT_SHA256` | for universal links (step 5) |

`ALEXA_VERIFY_SIGNATURE` defaults to on in production; only set it to `false` for local testing.

**Domain.** Production is `poddn.com` (registered at GoDaddy; apex A record and `www` CNAME point at
Vercel). Serve the apex directly and redirect `www.poddn.com` → `poddn.com`: Apple fetches
`/.well-known/apple-app-site-association` without following redirects (universal links), and Alexa
does not follow redirects to the skill endpoint.

## 4. Alexa skill

See [`integrations/alexa/README.md`](../integrations/alexa/README.md): set the endpoint domain in
`skill.json`, `ask deploy`, then put the skill id in `ALEXA_SKILL_ID`.

## 5. Mobile (Expo / EAS)

The EAS project (`@pensygroup/poddn`), its build settings and the store steps are in
[APP_STORE.md](APP_STORE.md). From a fresh setup:

```bash
cd apps/mobile
npx eas init                                   # creates the EAS project; export EAS_PROJECT_ID
npx eas env:create --name EXPO_PUBLIC_SUPABASE_URL --value <url> --environment production
npx eas env:create --name EXPO_PUBLIC_SUPABASE_ANON_KEY --value <anon key> --environment production
npx eas env:create --name EXPO_PUBLIC_WEB_URL --value https://<your-domain> --environment production
npx eas build --profile development --platform ios   # dev client (voice commands need native modules)
npx eas build --profile production --platform all
npx eas submit --platform all
```

Set `IOS_BUNDLE_ID` / `ANDROID_PACKAGE` (defaults `app.poddn.mobile`) before the first build and
use the same values on Vercel. OTA updates: `npx eas update --channel production`.

## Security checklist before launch

- [ ] Service role keys only on Railway and Vercel server env — never `EXPO_PUBLIC_*` / `NEXT_PUBLIC_*`.
- [ ] `ALEXA_SKILL_ID` set (rejects requests for other skills); signature verification on.
- [ ] Vercel Firewall rate limits on `/api/v1/devices/pair/*`, `/api/v1/command` and `/api/alexa`.
- [ ] Supabase Auth rate limits reviewed (email OTP sends).
- [ ] Someone owns the `reports` queue (moderation review tooling is v2).
- [ ] Trademark check for “Poddn”; register the store names (the domain is `poddn.com`, `BRAND.webHost`).

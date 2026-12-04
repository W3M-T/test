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
3. **Email (Resend).** Supabase's built-in sender only delivers to members of your Supabase org and is
   rate-limited, so open sign-up needs custom SMTP. We use **Resend**:
   1. Resend → **Domains** → add `poddn.com` → add the DKIM (`resend._domainkey`), SPF/MX (`send`) and
      DMARC (`_dmarc`) records it shows at the DNS host (GoDaddy) → wait for **Verified**.
   2. Resend → **Integrations → Supabase** → pick the Poddn project (fills in SMTP for you), or set
      **Auth → SMTP settings** by hand: host `smtp.resend.com`, port `465`, user `resend`, password = a
      Resend API key with *sending* access, sender `login@poddn.com`, name `Poddn`.
   3. **Auth → Rate limits**: raise *emails sent per hour* (the default is tiny; ~100/h for launch).
   4. **Auth → Providers → Email**: enabled, “Confirm email” off (the code *is* the confirmation),
      **Email OTP expiration `600`** seconds and OTP length `6`.
   5. **Auth → Email templates → Magic Link** and **Confirm signup**: subject `Your Poddn code: {{ .Token }}`,
      body = [`supabase/templates/sign_in_code.html`](../supabase/templates/sign_in_code.html) (6-digit code
      for `/login` plus the `{{ .ConfirmationURL }}` one-tap link, handled by `/auth/callback`).
4. **Auth → URL configuration**: site URL `https://poddn.com`; redirect URLs `https://poddn.com/**`,
   `https://www.poddn.com/**`, `poddn://**`.
5. Optional demo content: `SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run seed:demo -w @poddn/worker`.

## 2. Railway (worker)

See [`services/worker/README.md`](../services/worker/README.md). In short: new service from this
repo, **Root Directory empty**, config file `/services/worker/railway.json`, variables
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`
(optional `CLAUDE_MODEL`, `PUSH_ENABLED=true`). Check `GET /health`.

## 3. Vercel (web, Device API, Alexa endpoint)

See [`apps/web/README.md`](../apps/web/README.md). Import the repo, **Root Directory `apps/web`**
(keep “include files outside the root directory” on), framework Next.js. Variables:

| Variable | Value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | from step 1 |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | from step 1 (server only) |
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

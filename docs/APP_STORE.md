# App Store and Google Play release

How the Poddn phone app (`apps/mobile`) gets built and into the stores. The general deploy
order is in [DEPLOY.md](DEPLOY.md). This page is the store part.

## What is set up

| Piece | State |
| --- | --- |
| Expo project | `@pensygroup/poddn` (id `ef2fdc20-0969-4504-941d-b7c1caebf069`), set in `apps/mobile/app.config.ts` (`owner`, `extra.eas.projectId`; `EAS_PROJECT_ID` still overrides) |
| App IDs | iOS bundle `app.poddn.mobile`, Android package `app.poddn.mobile`, Apple team `7ARWF4RSX3` (Pensy Group LLC) |
| Version | `1.0.0`. Build numbers are kept by EAS (`appVersionSource: remote`, `autoIncrement` on production) |
| Build settings on EAS | `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_WEB_URL` (`https://www.poddn.com`), `EXPO_PUBLIC_WEB_HOST`, in the development, preview and production environments. Without the Supabase pair the app runs in **demo mode** (sample voices, nothing saved), so check them before any store build: `eas env:list --environment production` |
| Android signing | Upload keystore created and stored by EAS. SHA-256 `67:04:36:2C:8C:FE:5A:EF:85:6C:E5:17:77:CE:69:92:A1:BC:EE:AB:3B:51:B6:EF:BA:DF:63:86:03:F2:06:26`, SHA-1 `DE:0F:C6:D0:BD:49:AC:60:D2:D7:B3:B7:6E:60:9D:CC:DB:C0:AA:22` |
| iOS signing | Not yet: needs one sign-in to the Apple Developer account (step 1 below) |
| App links | The app claims `poddn.com` and `www.poddn.com` (the site serves from www, and Apple and Google don't follow redirects when they check). `ANDROID_CERT_SHA256` on Vercel publishes the upload key in `/.well-known/assetlinks.json` |
| App Store listing | `apps/mobile/store.config.json` (title, subtitle, keywords, description, URLs, categories), pushed with `eas metadata:push` |

## 1. First iOS build (once, on a Mac or any computer with Node)

The first iOS build has to sign in to Apple to create the distribution certificate and
provisioning profile (with push, Sign in with Apple and associated domains). EAS keeps them,
so later builds, including ones started from here, need no sign-in.

```bash
cd apps/mobile
npx eas-cli@latest login                     # the pensygroup Expo account
npx eas-cli@latest build -p ios --profile production --auto-submit
```

Answer the prompts: log in to the Apple account that is an Admin of the Pensy Group LLC team,
let EAS generate the certificate and profile, and let `--auto-submit` create the app in App
Store Connect (name **Poddn**, SKU e.g. `poddn-ios`) and create an App Store Connect API key
when it asks. The build lands in **TestFlight** about 30 minutes after it finishes.

Then add the App Store Connect app id to `submit.production.ios.ascAppId` in `eas.json`
(App Store Connect → the app → App Information → Apple ID) so later submits need no prompts.

Push notifications on iPhone: when the build asks whether to set up a push key (Apple Push
Notifications service), say yes. EAS keeps the key and Expo uses it to deliver to iPhones.

## 2. TestFlight

App Store Connect → Poddn → TestFlight → **Internal Testing** → new group → add the team
(up to 100 people with App Store Connect access, no review needed). For people outside the
team, an **External** group (up to 10,000, needs a short beta review) gives a public link.

Install TestFlight on the phone, accept the invite, install Poddn, and check before going
further: email sign-in code, Sign in with Apple, Google sign-in, recording and posting,
playback with the screen locked, push notifications, opening a `www.poddn.com/b/…` link
from Messages, and deleting an account.

## 3. App Store submission

```bash
cd apps/mobile
npx eas-cli@latest metadata:push             # listing text from store.config.json
```

Then in App Store Connect, things `store.config.json` doesn't carry:

- **Screenshots**: 6.9" iPhone (1320 × 2868) is required; 3 to 10. iPhone-only app
  (`supportsTablet: false`), so no iPad shots. Good ones: the feed, the recorder, a pod with
  captions and voice replies, hands-free mode, the profile.
- **Age rating**: **16+**, the Terms' minimum age. User-generated content and user messaging
  (comments and voice replies) yes; no ads, unrestricted web access, gambling, contests or
  medical content; set the age override to 16+.
- **App Privacy** (all "linked to the user", none "used for tracking"):

  | Apple category | Data | Purpose |
  | --- | --- | --- |
  | Contact info | Email address | App functionality |
  | User content | Audio (pods, voice replies), photos (profile picture), other user content (titles, captions, comments, bio, website and social links) | App functionality |
  | Identifiers | User ID | App functionality |
  | Usage data | Product interaction (listens, skips, likes, follows) | App functionality, analytics (first-party) |
  | Search history | Searches in the app | App functionality |
  | Other data | Date of birth (age check only) | App functionality |
  | Diagnostics | Crash data, only once `EXPO_PUBLIC_SENTRY_DSN` is set | App functionality |

- **Sign-in information for the reviewer**: the app signs in with an emailed code, which a
  reviewer can't receive. Say so in the notes and point them at Continue with Apple (below).
  If Apple still asks for a demo account, add one they can use without email.
- **Review notes** (paste into App Review Information → Notes, with your contact name, email
  and phone; leave "Sign-in required" off):

  > Poddn is a voice network for parents. Sign in with the "Continue with Apple" button (tap You
  > in the bottom bar, then Sign in); it creates an account in a few seconds. Email sign-in uses
  > a one-time code sent by email, so no password demo account is needed. Record a pod with the
  > mic button in the bottom bar; it is transcribed and appears in the feed. Pods and profiles
  > have Report and Block in their "•••" menu, and a long press on a comment offers the same;
  > reports go to our moderators (Community Guidelines: https://www.poddn.com/guidelines).
  > Accounts can be deleted in Settings → Delete account. The microphone is used only while
  > recording or when the user turns on voice commands; background audio keeps the feed playing
  > with the screen locked.

- **Content**: App Review tests the app as a new user. A feed with a handful of pods from one
  account can be rejected as incomplete (guideline 4.2). Have the team post real pods across
  the categories before sending it for review. TestFlight has no such bar.
- **Age rating**: Apple added a social-media question that `eas metadata:push` doesn't send yet,
  so the questionnaire isn't in `store.config.json`: answer it in App Store Connect, as above.
- **Release**: `store.config.json` asks for a phased release with manual release after
  approval, so you choose the launch moment.

## 4. Google Play

1. Create the developer account as an **organization** (Pensy Group LLC). That needs a D-U-N-S
   number and website verification, but skips the rule that new personal accounts must run a
   closed test with 12 testers for 14 days before production.
2. Play Console → **Create app** → Poddn, app, free.
3. **Testing → Internal testing → Create release** → upload the `.aab` from the first EAS
   build (Expo dashboard → build → Download). Accept Play App Signing.
4. Play Console → **Setup → App signing**: copy the **app signing key** SHA-256 and add it to
   `ANDROID_CERT_SHA256` on Vercel after the upload key, comma-separated, then redeploy. Without
   it, links won't open the Play-installed app. To turn on Google sign-in for Android, create
   an Android OAuth client in Google Cloud with package `app.poddn.mobile` and that SHA-1, then
   set `EXPO_PUBLIC_GOOGLE_ANDROID=on` on EAS.
5. **Service account** for automatic uploads: follow https://expo.fyi/creating-google-service-account,
   then Expo dashboard → Poddn → Credentials → Android → Service account key. After that:
   `npx eas-cli@latest build -p android --profile production --auto-submit` (track `internal`).
6. **Push notifications on Android** need Firebase Cloud Messaging: create a Firebase project,
   add an Android app with package `app.poddn.mobile`, download `google-services.json`, and store
   it on EAS (from `apps/mobile`): `npx eas-cli@latest env:create --name GOOGLE_SERVICES_JSON
   --type file --value ./google-services.json --environment production --visibility plaintext`.
   `app.config.ts` uses it from the next store build on. Then Firebase → Project settings → Service accounts → generate a key, and upload it
   at Expo dashboard → Poddn → Credentials → Android → FCM V1 service account key. Without these,
   Android phones can't register for push (iPhone, browsers and email are unaffected).
7. Store listing and policy forms: short description (80 chars), full description (reuse the
   App Store one), 512 × 512 icon, 1024 × 500 feature graphic, phone screenshots; privacy policy
   `https://www.poddn.com/privacy`; **account deletion URL** `https://www.poddn.com/account/delete`;
   Data safety (same data as the Apple table; encrypted in transit; users can request
   deletion); content rating questionnaire (social, user-generated content, users interact);
   target audience 16+ (not designed for children).

## Later releases

**JavaScript changes reach phones on their own.** Every push to the production branch that
touches `apps/mobile/**` or `packages/core/**` runs the Expo workflow
`apps/mobile/.eas/workflows/publish-production-update.yml`, which publishes an EAS Update to the
`production` channel with the production settings. The GitHub repo is linked to the Expo project
(base directory `apps/mobile`) so Expo sees those pushes. Runs are listed at
expo.dev → Poddn → Workflows; to publish by hand: `npx eas-cli@latest workflow:run publish-production-update.yml`
(from `apps/mobile`).

On the phone (`src/lib/live-updates.ts`) the app checks when it opens and whenever it comes back
to the foreground, downloads the update in the background, and switches to it the next time it
comes back to the foreground while nothing is playing and nobody is recording. Failing that, it
loads on the next launch.

What an update can't change: anything native (a new native module, a permission, an icon, app
links or other app config). For those, bump `version` in `app.config.ts` (the runtime follows the
version, so older builds never get an update they can't run), then
`npx eas-cli@latest build --profile production --auto-submit` per platform.

The website is a separate app (Next.js on Vercel). Shared things (the categories, voice
commands and other `@poddn/core` code, plus everything on the server: database, AI, feeds) update
both at once. Screens built for the website only change the website.

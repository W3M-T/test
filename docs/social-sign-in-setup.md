# Social sign-in: what to register

## 1. Auth stack
- **Supabase Auth.** Project ref `hrfclqvdkhvrnhpmsnfm`, no custom auth domain.
- **Every social sign-in uses ID tokens.** Web, iOS and Android all hand Google's or Apple's ID token to Supabase `signInWithIdToken`. Nothing uses an OAuth redirect.
- **Supabase callback:** `https://hrfclqvdkhvrnhpmsnfm.supabase.co/auth/v1/callback`. It's registered on the web client, but only an OAuth redirect flow would use it, and none does today.
- **Web:** Next.js on Vercel, with Google Identity Services' button.
- **Native:** Expo with `@supabase/supabase-js`, using the Apple and Google native SDKs. Email codes still work as before.

## 2. App identifiers
- **iOS bundle ID:** `app.poddn.mobile`.
  - That's the default in `apps/mobile/app.config.ts`. It can be overridden with the `IOS_BUNDLE_ID` env var, and no override is set anywhere I can see.
- **Android package:** `app.poddn.mobile`, overridable with `ANDROID_PACKAGE`.
- **Signing SHA-1: not available yet.**
  - The pensygroup Expo account only has `@pensygroup/pensy-mobile`. There's no Poddn EAS project, no builds and no stored credentials (`EAS_PROJECT_ID` is unset).
  - So there's no keystore SHA-1 and no Play App Signing SHA-1.
  - Create the Android OAuth client after `eas init` plus the first Android build, or `eas credentials`, and again for the Play App Signing key once the app is on Play.
  - Until then Google stays hidden on Android (`EXPO_PUBLIC_GOOGLE_ANDROID` isn't `on`).

## 3. Origins and redirect URIs

### Google Cloud, Web OAuth client
**Authorized JavaScript origins.** These are required: Google's button only works on an origin listed here, and Google allows no wildcards.
- `https://www.poddn.com` (production; `poddn.com` 308-redirects here)
- `https://poddn.com`
- `https://wwtb.poddn.com`
- `http://localhost:3000`
- Each Vercel preview you want to test, listed one by one. For this branch: `https://poddn-git-ccr-773836cb-vuyurc-w3-m-dev.vercel.app`.

**Authorized redirect URIs:** `https://hrfclqvdkhvrnhpmsnfm.supabase.co/auth/v1/callback`. It's harmless, though the ID-token flow doesn't use it.

### Google Cloud, iOS OAuth client
- Bundle ID `app.poddn.mobile`. Team ID is optional here.

### Google Cloud, Android OAuth client
- Package `app.poddn.mobile` plus the SHA-1 above. Create it later.

### Supabase dashboard
**Authentication → URL configuration → Redirect URLs** (allow-list; for email links and any future redirect flow):
- `https://www.poddn.com/auth/callback**`
- `https://poddn.com/auth/callback**`
- `https://wwtb.poddn.com/auth/callback**`
- `https://*-w3-m-dev.vercel.app/auth/callback**` (Vercel previews)
- `http://localhost:3000/auth/callback**`

**Authentication → Providers → Google:**
- Enable it.
- **Client IDs:** the *web* client ID, then a comma, then the iOS client ID (and the Android client ID later).
- **Client secret:** leave it empty. ID-token sign-in doesn't need one; only an OAuth redirect flow would.
- Turn on **"Skip nonce check"**: the native Google SDK on iOS doesn't let us set a nonce. The web still sends one.

**Authentication → Providers → Apple:**
- Enable it.
- **Client IDs:** `app.poddn.mobile` (native). Add a Services ID only if you also want Apple on the web later. That isn't in this scope.

## 4. Apple
- **Team ID:** `7ARWF4RSX3` (Pensy Group LLC, the same team as Pensy Mobile).
  - It's set as `ios.appleTeamId` in `apps/mobile/app.config.ts`, overridable with `APPLE_TEAM_ID`.
  - It's also set as `submit.production.ios.appleTeamId` in `apps/mobile/eas.json`.
- **App ID:** none exists for `app.poddn.mobile` yet, and that's deliberate. The first EAS iOS build registers it under that team, with the **Sign in with Apple** capability. The `expo-apple-authentication` plugin and `ios.usesAppleSignIn` request that capability.
- Native sign-in only needs the bundle ID as Supabase's Apple client ID. No key or Services ID is needed for iOS-only.
- **Scopes:** email only. Poddn shows usernames, so it doesn't ask Apple for a name.
- **Account deletion (TN3194):** the delete-account screens (web and app) tell people who signed in with Apple to also go to Settings → your name → Sign-In & Security → Sign in with Apple → Poddn → Stop Using Apple ID. Server-side token revocation is a later step.

## 5. Implementation (this branch)

### Native app (iOS, and Android once it's built)
- **Sign in with Apple:** `expo-apple-authentication`, iOS only, using Apple's own button.
  - It passes the SHA-256 of a nonce to Apple and the raw nonce to Supabase `signInWithIdToken({ provider: 'apple', token, nonce })`.
  - `ios.usesAppleSignIn` and the plugin add the entitlement.
- **Google:** `@react-native-google-signin/google-signin`, then `signInWithIdToken({ provider: 'google', token })`.
  - The Poddn web and iOS client IDs are built in. The `EXPO_PUBLIC_GOOGLE_*_CLIENT_ID` vars override them, or `off` hides Google.
  - Android stays hidden until `EXPO_PUBLIC_GOOGLE_ANDROID=on` (after the Android OAuth client exists).
  - The iOS URL scheme is derived from the iOS client ID.
- **Existing email sign-in:** email codes stay as they are.

### Web (poddn.com and wwtb.poddn.com)
- **The button:** Google Identity Services' own "Continue with Google" button, on log in and sign up.
- **The flow:** the button returns an ID token for the web client, and Supabase `signInWithIdToken` verifies it (with a hashed nonce).
- **Why this way:** there's no redirect and no client secret, and Google's prompt shows poddn.com.
- **Requirement:** every origin the button is used on must be listed under the web client's Authorized JavaScript origins (section 3), Vercel previews included.
- **Where it shows:** log in, sign up, the account pages (delete and export) and device linking.
  - On the account pages and device linking, a Google login that hasn't finished Poddn's setup is sent to `/login` first.
  - It's not on the admin and moderator consoles.
- **Hiding it:** the button uses the Poddn web client ID by default. Set `NEXT_PUBLIC_GOOGLE_CLIENT_ID=off` to hide it.

### Account linking
- Google emails are verified, so Supabase links a Google sign-in to the existing Poddn account with the same email. This is Supabase's default automatic identity linking.
- Apple links the same way when Apple shares the real address. A private-relay address becomes its own account.

### New social users
- **Web:** they finish the existing profile setup on `/login` (choose a username, age gate). The username starts from the email name.
- **App:** they go through the existing onboarding screen.

### WWTB
**Signing in:** email or username and password, or "Continue with Google".
- Google here is for existing accounts. The server verifies the token locally against Google's keys (JWKS) and checks that a confirmed Poddn account has that Google email.
  - If none does, it points to joining with a code instead of signing them up. It has its own rate limit (`wwtb_google`).
  - That check is a courtesy in the page. The real guard is the database: `wwtb.viewer()` and the roster decide what any account can see.

**Joining:** the team code first, then either of two ways (`POST /api/auth/wwtb-join`).
- **Sign up with Google (the main path, `join-google`).** The server:
  - verifies the Google token and the code;
  - creates the account confirmed, since Google verified the email, with the typed username and no password;
  - links it to the roster row, or deletes it again if the code was used in the meantime.
  - Then the browser signs in with the same token.
- **Email and password (`join`).** It proves the email first:
  - The server creates an *unconfirmed* account (`generateLink` signup) and emails the usual 6-digit code. Its one-tap link goes to `wwtb.poddn.com/auth/callback`.
  - The browser keeps the team code, confirms with `verifyOtp`, and the code is redeemed only once the person is signed in.
  - No typed email is ever created confirmed.
  - An existing never-confirmed sign-up for that email is left alone, not deleted.
- **Callback:** on the WWTB host, `/auth/callback` returns to the board, except password-reset links, which still go to `/reset-password`.

### Settings
| Where | Variable | Value |
| --- | --- | --- |
| Code defaults | Google web and iOS client IDs | Already built in (public identifiers). The env vars below only override them |
| EAS / `apps/mobile` | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | Optional override, or `off` |
| EAS / `apps/mobile` | `EXPO_PUBLIC_GOOGLE_ANDROID` | `on` once the Android OAuth client exists |
| Vercel (poddn) | `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Optional override, or `off` |
| Supabase dashboard | Google provider | Enabled. Client IDs: web first, then iOS. "Skip nonce check" on (native iOS). No secret is needed for ID-token sign-in |
| Google Cloud, web client | Authorized JavaScript origins | Every origin in section 3, including each preview you test |
| Supabase dashboard | Apple provider | Client IDs: `app.poddn.mobile` |

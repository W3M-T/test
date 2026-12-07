# Social sign-in: what to register

## 1. Auth stack
- **Supabase Auth.** Project ref `hrfclqvdkhvrnhpmsnfm`, no custom auth domain.
- **Supabase callback** (the only Google/Apple redirect URI for the web flow):
  `https://hrfclqvdkhvrnhpmsnfm.supabase.co/auth/v1/callback`
- **Web:** Next.js on Vercel.
  - Browser client: `@supabase/ssr` `createBrowserClient` (PKCE, cookie storage).
  - Our own callback is `/auth/callback`, which already does `exchangeCodeForSession`.
- **Native:** Expo with `@supabase/supabase-js`. Today it uses email OTP.
  - Plan: `signInWithIdToken` with a native Apple or Google token. No browser redirect.

## 2. App identifiers
- **iOS bundle ID:** `app.poddn.mobile`.
  - That's the default in `apps/mobile/app.config.ts`. It can be overridden with the `IOS_BUNDLE_ID` env var, and no override is set anywhere I can see.
- **Android package:** `app.poddn.mobile`, overridable with `ANDROID_PACKAGE`.
- **Signing SHA-1: not available yet.**
  - The pensygroup Expo account only has `@pensygroup/pensy-mobile`. There's no Poddn EAS project, no builds and no stored credentials (`EAS_PROJECT_ID` is unset).
  - So there's no keystore SHA-1 and no Play App Signing SHA-1.
  - Create the Android OAuth client after `eas init` plus the first Android build, or `eas credentials`, and again for the Play App Signing key once the app is on Play.
  - Until then the web client ID is enough to write the code.

## 3. Origins and redirect URIs

### Google Cloud, Web OAuth client
**Authorized redirect URIs** (only this one):
- `https://hrfclqvdkhvrnhpmsnfm.supabase.co/auth/v1/callback`

**Authorized JavaScript origins** (not strictly needed for the redirect flow, but harmless and useful later):
- `https://www.poddn.com` (production; `poddn.com` 308-redirects here)
- `https://poddn.com`
- `https://wwtb.poddn.com`
- `http://localhost:3000`

Google doesn't accept wildcard origins, so Vercel previews can't be listed. They don't need to be: the redirect goes through Supabase.

### Google Cloud, iOS OAuth client
- Bundle ID `app.poddn.mobile`. Team ID is optional here.

### Google Cloud, Android OAuth client
- Package `app.poddn.mobile` plus the SHA-1 above. Create it later.

### Supabase dashboard
**Authentication → URL configuration → Redirect URLs** (allow-list):
- `https://www.poddn.com/auth/callback**`
- `https://poddn.com/auth/callback**`
- `https://wwtb.poddn.com/auth/callback**`
- `https://*-w3-m-dev.vercel.app/auth/callback**` (Vercel previews)
- `http://localhost:3000/auth/callback**`

**Authentication → Providers → Google:**
- Enable it.
- **Client ID:** the *web* client ID, then a comma, then the iOS client ID (and the Android client ID later).
- **Client secret:** the web client secret.
- Turn on **"Skip nonce check"**: the native Google SDK on iOS doesn't let us set a nonce.

**Authentication → Providers → Apple:**
- Enable it.
- **Client IDs:** `app.poddn.mobile` (native). Add a Services ID only if you also want Apple on the web later. That isn't in this scope.

## 4. Apple
- **Team ID:** `7ARWF4RSX3` (Pensy Group LLC, the same team as Pensy Mobile).
  - It's set as `ios.appleTeamId` in `apps/mobile/app.config.ts`, overridable with `APPLE_TEAM_ID`.
  - It's also set as `submit.production.ios.appleTeamId` in `apps/mobile/eas.json`.
- **App ID:** none exists for `app.poddn.mobile` yet, and that's deliberate. The first EAS iOS build registers it under that team, with the **Sign in with Apple** capability. The `expo-apple-authentication` plugin and `ios.usesAppleSignIn` request that capability.
- Native sign-in only needs the bundle ID as Supabase's Apple client ID. No key or Services ID is needed for iOS-only.

## 5. Implementation (this branch)

### Native app (iOS, and Android once it's built)
- **Sign in with Apple:** `expo-apple-authentication`, iOS only, using Apple's own button.
  - It passes the SHA-256 of a nonce to Apple and the raw nonce to Supabase `signInWithIdToken({ provider: 'apple', token, nonce })`.
  - `ios.usesAppleSignIn` and the plugin add the entitlement.
- **Google:** `@react-native-google-signin/google-signin`, then `signInWithIdToken({ provider: 'google', token })`.
  - The button and the native plugin only turn on when `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` (and, on iOS, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`) are set.
  - The iOS URL scheme is derived from the iOS client ID.
- **Existing email sign-in:** email codes stay as they are.

### Web (poddn.com and wwtb.poddn.com)
- **The button:** Google Identity Services' own "Continue with Google" button, on log in and sign up.
- **The flow:** the button returns an ID token for the web client, and Supabase `signInWithIdToken` verifies it (with a hashed nonce).
- **Why this way:** there's no redirect and no client secret, and Google's prompt shows poddn.com.
- **Requirement:** the page's origin must be listed under the web client's Authorized JavaScript origins. That covers poddn.com, www.poddn.com, wwtb.poddn.com and localhost:3000, plus the preview origin below for testing.
- **Hiding it:** the button uses the Poddn web client ID by default. Set `NEXT_PUBLIC_GOOGLE_CLIENT_ID=off` to hide it.

### Account linking
- Google emails are verified, so Supabase links a Google sign-in to the existing Poddn account with the same email. This is Supabase's default automatic identity linking.
- Apple links the same way when Apple shares the real address. A private-relay address becomes its own account.

### New social users
- **Web:** they finish the existing profile setup on `/login` (choose a username, age gate). The username starts from the email name.
- **App:** they go through the existing onboarding screen.

### WWTB
- **New members:** still team-code only.
- **Join with Google instead:** offered only after a code checks out. The code waits in the browser while Google signs them in, then it's redeemed and links the account.
- **Existing members:** can use "Continue with Google" on the sign-in card. The callback on the WWTB host returns to the board, not to Poddn's `/login`.
- **Known gap:** a Google sign-in on WWTB by someone with no code creates a Poddn account, as Google sign-in does anywhere, but they only reach the code screen. They see nothing.

### Env vars to set once the IDs exist
| Where | Variable | Value |
| --- | --- | --- |
| Code defaults | Google web and iOS client IDs | Already built in (public identifiers). The env vars below only override them |
| EAS / `apps/mobile` | `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | Optional override, or `off` |
| Vercel (poddn) | `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | Optional override, or `off` |
| Supabase dashboard | Google provider | Enabled. Client IDs: web first, then iOS. "Skip nonce check" on (native iOS). No secret is needed for ID-token sign-in |
| Google Cloud, web client | Authorized JavaScript origins | Add `https://poddn-git-ccr-773836cb-vuyurc-w3-m-dev.vercel.app` to test the preview (Google has no wildcards) |
| Supabase dashboard | Apple provider | Client IDs: `app.poddn.mobile` |

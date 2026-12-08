# Poddn — Alexa skill

Lean-back Poddn on smart speakers. Invocation name: **“podden”**
(“Alexa, open Poddn”, “Alexa, ask Poddn who is this”).

- **Endpoint:** `https://www.poddn.com/api/alexa` (`apps/web/app/api/alexa/route.ts`). Use the `www`
  host: Vercel redirects `poddn.com` → `www.poddn.com`, and Alexa does not follow redirects.
- **Interfaces:** `AUDIO_PLAYER` — the feed streams as AudioPlayer items; the queue state
  (mode, topic, current, history) is encoded in the AudioPlayer token, so the endpoint is stateless.
- **Interaction model:** generated from `@poddn/core` topics —
  `npx tsx integrations/alexa/scripts/build-model.ts` (a test fails if it drifts).

## What it does

| Say | Result |
| --- | --- |
| “Alexa, open Poddn” | Plays For You (announces each speaker) |
| “Alexa, next / previous / pause / resume / start over” | Built-in AudioPlayer navigation |
| “Alexa, ask Poddn to play wins” | Category feed: venting, tips, wins, questions or funny (+ synonyms such as “rants”, “advice”, “laughs”) |
| “Alexa, ask Poddn to play trending / following” | Feed switch |
| “Alexa, ask Poddn who is this” | Speaker + what they said (anonymous stays anonymous) |
| “Alexa, tell Poddn I like this / save this / follow them” | Needs a linked account |
| “Alexa, tell Poddn comment that was so true” | Posts a text comment (`source = alexa`) |
| “Alexa, tell Poddn I have a thought” / “record a pod” | Sends a **record button** to the linked phone (push) that opens the recorder |
| “Alexa, tell Poddn reply” (while a pod plays) | Stops playback and sends a push that opens the reply recorder for that pod |
| “Alexa, ask Poddn to link my account” | Speaks a 6-digit code to enter at `/link` or in the app |

### Recording

Alexa skills never receive the user's audio (only recognised text), so a speaker can't record a
pod. Recording hands off to the phone: `request_record_prompt()` queues a push (one per 20 s) and
the worker's push sender sends it as type `record` within ~15 s. The phone app opens
`/record` or `/record?replyTo=<pod>` (via `data.url`, no app update needed); a browser with push on
opens `/record` or the pod's page. With no phone or browser to reach, Alexa says how to turn
notifications on. Needs `PUSH_ENABLED=true` on the worker.

Account linking uses Poddn’s **device-code pairing**, not Alexa OAuth account linking: the
code is bound to the Alexa `userId`, and once claimed the skill recognises that user
(`resolve_device(null, 'alexa', userId)`). No login screen on a speaker.

Listening is reported from `PlaybackFinished` (completed) and `PlaybackStopped`
(partial, with the offset), so Alexa listens feed the ranking like any other surface.

## Deploy with the ASK CLI

```bash
npm i -g ask-cli && ask configure
# skill-package/skill.json points at https://www.poddn.com (poddn.com redirects to www, and Alexa
# does not follow redirects to the endpoint).
cd integrations/alexa
ask deploy              # creates/updates the skill + interaction model
ask smapi get-skill-status -s <skill-id>
```

Then set `ALEXA_SKILL_ID=<skill-id>` and `ALEXA_VERIFY_SIGNATURE=true` on Vercel. `ALEXA_SKILL_ID` is
required in production: without it the endpoint rejects every request (503) rather than accept any skill.

## Certification checklist

- [x] Request signature + timestamp verification (`lib/alexa/verify.ts`: cert URL rules, SAN
      `echo-api.amazon.com`, chain to a trusted root, `Signature-256`, 150s window)
- [x] Application id check (`ALEXA_SKILL_ID`; fails closed in production when unset)
- [x] Required built-ins: Help, Stop, Cancel, NavigateHome, Fallback
- [x] AudioPlayer built-ins: Pause, Resume, Next, Previous, StartOver; Loop/Shuffle/Repeat answer “not supported”
- [x] AudioPlayer + PlaybackController requests answer with directives only (no speech)
- [x] HTTPS audio URLs with a trusted certificate (Supabase Storage / Vercel)
- [x] Icons are served at `/icon-108.png` and `/icon-512.png`; privacy policy (`/privacy`) and terms
      (`/terms`) live on the web app; `skill.json` points at `https://www.poddn.com`
      (the pages carry a “Draft — pending legal review” banner until counsel signs off)
- [x] `usesPersonalInfo: true` — the skill links an Alexa account to a Poddn account (pairing code bound to the
      Alexa `userId`) and records likes, saves, follows, comments and listens for linked users
- [ ] **One-word invocation name.** “podden” is a single word, which Amazon only accepts when it is your brand
      and you can show ownership (trademark registration or equivalent) during certification. If that isn’t
      ready, switch to a two-word name such as “podden voices” (not “app” or “skill”, which Amazon rejects) in `scripts/build-model.ts`, regenerate the model, and
      update `examplePhrases` + `INVOCATION_NAME` in `apps/web/lib/alexa/handler.ts`
- [ ] **Account linking review.** Linking uses a spoken 6-digit code instead of Alexa OAuth account linking.
      Confirm with Amazon during certification that this is acceptable; the fallback is OAuth account linking
      backed by Supabase Auth
- [ ] Test on an Echo device and in the developer console simulator (AudioPlayer needs a real device or the console's “Device Display” off)

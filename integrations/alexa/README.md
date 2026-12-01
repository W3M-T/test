# Vox Voices — Alexa skill

Lean-back Vox on smart speakers. Invocation name: **“vox voices”**
(“Alexa, open Vox Voices”, “Alexa, ask Vox Voices who is this”).

- **Endpoint:** `https://<your-domain>/api/alexa` (`apps/web/app/api/alexa/route.ts`)
- **Interfaces:** `AUDIO_PLAYER` — the feed streams as AudioPlayer items; the queue state
  (mode, topic, current, history) is encoded in the AudioPlayer token, so the endpoint is stateless.
- **Interaction model:** generated from `@vox/core` topics —
  `npx tsx integrations/alexa/scripts/build-model.ts` (a test fails if it drifts).

## What it does

| Say | Result |
| --- | --- |
| “Alexa, open Vox Voices” | Plays For You (announces each speaker) |
| “Alexa, next / previous / pause / resume / start over” | Built-in AudioPlayer navigation |
| “Alexa, ask Vox Voices to play tech” | Topic feed (20 topics + synonyms) |
| “Alexa, ask Vox Voices to play trending / following” | Feed switch |
| “Alexa, ask Vox Voices who is this” | Speaker + what they said (anonymous stays anonymous) |
| “Alexa, tell Vox Voices I like this / save this / follow them” | Needs a linked account |
| “Alexa, tell Vox Voices comment that was so true” | Posts a text comment (`source = alexa`) |
| “Alexa, ask Vox Voices to link my account” | Speaks a 6-digit code to enter at `/link` or in the app |

Account linking uses Vox’s **device-code pairing**, not Alexa OAuth account linking: the
code is bound to the Alexa `userId`, and once claimed the skill recognises that user
(`resolve_device(null, 'alexa', userId)`). No login screen on a speaker.

Listening is reported from `PlaybackFinished` (completed) and `PlaybackStopped`
(partial, with the offset), so Alexa listens feed the ranking like any other surface.

## Deploy with the ASK CLI

```bash
npm i -g ask-cli && ask configure
# Replace REPLACE_WITH_YOUR_DOMAIN in skill-package/skill.json with your Vercel domain.
cd integrations/alexa
ask deploy              # creates/updates the skill + interaction model
ask smapi get-skill-status -s <skill-id>
```

Then set `ALEXA_SKILL_ID=<skill-id>` and `ALEXA_VERIFY_SIGNATURE=true` on Vercel.

## Certification checklist

- [x] Request signature + timestamp verification (`lib/alexa/verify.ts`: cert URL rules, SAN
      `echo-api.amazon.com`, chain to a trusted root, `Signature-256`, 150s window)
- [x] Application id check (`ALEXA_SKILL_ID`)
- [x] Required built-ins: Help, Stop, Cancel, NavigateHome, Fallback
- [x] AudioPlayer built-ins: Pause, Resume, Next, Previous, StartOver; Loop/Shuffle/Repeat answer “not supported”
- [x] AudioPlayer + PlaybackController requests answer with directives only (no speech)
- [x] HTTPS audio URLs with a trusted certificate (Supabase Storage / Vercel)
- [ ] Icons are served at `/icon-108.png` and `/icon-512.png`; also set, privacy policy and terms URLs on your production domain
- [ ] Test on an Echo device and in the developer console simulator (AudioPlayer needs a real device or the console's “Device Display” off)

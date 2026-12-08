# Devices: glasses, earbuds, Alexa, VR

Poddn treats the screen as optional. This doc explains how each surface works today and how
to extend it.

## 1. Smart glasses & earbuds (Ray-Ban Meta, Android XR glasses, AirPods, Pixel Buds…)

To the phone these are Bluetooth audio devices: speaker + mic + media buttons. Poddn is built
around that:

| Need | How Poddn does it | Where |
| --- | --- | --- |
| Hear the feed with the phone in a pocket | The feed **is** the system audio playlist (`expo-audio` `AudioPlaylist`), background audio enabled | `apps/mobile/src/providers/player.tsx` |
| Next / previous from the glasses | Lock-screen controls with `showNextTrack/showPreviousTrack`; AVRCP next/prev → `trackChanged` → the visible feed scrolls to match | same |
| Know who's talking without looking | Optional narrator (“Maya, on technology. 48 seconds.”) before each blurb; always on in hands-free mode | `narratorIntro()` in `packages/core/src/glance.ts` |
| Confirm actions without looking | Earcons (like, save, posted, listening on/off) + haptics | `apps/mobile/src/lib/feedback.ts`, `assets/earcons/` |
| Talk back | Voice commands via on-device speech recognition, routed through Bluetooth (`allowBluetooth`) | `apps/mobile/src/providers/voice.tsx` |
| Record with the glasses' mic | The recorder picks a Bluetooth/HFP input when one is connected | `apps/mobile/app/record.tsx` |
| Consistent volume on open-ear speakers | Every upload normalized to −16 LUFS, silence trimmed | `services/worker/src/audio/pipeline.ts` |
| A heads-up display | `toGlanceCard()` — 2 lines × 32 chars, no emoji — used by lock screen, hands-free screen, Alexa cards, notifications | `packages/core/src/glance.ts` |

**Hands-free mode** (glasses icon, top-left of the feed) is the glasses-first screen: huge
controls, narrator on, “tap and say a command” or *Always listening* (continuous recognition,
opt-in, uses more battery).

### Voice grammar (shared by phone, web/VR and Alexa)

`parseVoiceCommand()` in `packages/core/src/voice.ts` (unit-tested). Strips wake words and
filler (“uh, hey Poddn, next one please” → `next`).

| Say | Command |
| --- | --- |
| next · skip · nope / back · previous | navigate |
| pause · stop · hold on / play · resume · keep going / again · start over | playback |
| like that · I like this / save it / follow them / unfollow | social |
| who is this · who's talking | speaks the speaker's name + topic |
| reply · respond / record · I have a thought | opens the recorder and starts recording |
| done · stop (while recording) → post it · yes / cancel · never mind | recording flow |
| play tech · go to relationships · science / trending · following · for you | feeds |
| faster · slower · normal speed · read it to me | listening |

### Going deeper (v2)

- **Meta Wearables Device Access Toolkit** — native module (Expo Modules API) for direct
  glasses integration beyond Bluetooth audio.
- **Android XR glasses** — projected glance UI from the Android app.
- **Siri App Intents / Android App Actions** — “Hey Siri, play Poddn”, “Hey Google, reply on Poddn”.

## 2. Alexa

Custom skill **“Poddn”** — see [`integrations/alexa/README.md`](../integrations/alexa/README.md).
Streams the feed with the AudioPlayer interface, supports next/previous/pause/resume,
“who is this”, like/save/follow, topic & feed switching, text comments, recording by hand-off
(“tell Poddn I have a thought” / “reply” sends a push that opens the phone's recorder, since skills
can't capture audio), and account linking by spoken 6-digit code. Endpoint: `apps/web/app/api/alexa/route.ts` (stateless; queue lives in
the AudioPlayer token). Request signatures are verified in production.

## 3. VR (Meta Quest and other headset browsers)

`/listen` on the web app is the VR client: open it in the Quest browser and install it as a
PWA. Controller mapping (Gamepad API, `standard` + `xr-standard`):

| Input | Action |
| --- | --- |
| Thumbstick down / up | next / previous |
| A | play / pause |
| Trigger | like |
| Keyboard ↑ ↓ Space L S F V N | browse, play, like, save, follow, voice, narrator |

## 4. Device pairing (any device)

```
device                         Poddn web (Vercel)                     user's phone
  │ POST /api/v1/devices/pair/start ──► start_device_link() → code "482 915"
  │ ◄── { code, link_id, poll_secret }
  │ shows / speaks the code ───────────────────────────────────────► Settings → Devices (or /link)
  │                                                                  claim_device_link("482915")
  │ POST /api/v1/devices/pair/poll ──► poll_device_link() ──► { status: linked, token }
  │ Authorization: Bearer <token> on every call afterwards (only its SHA-256 is stored)
```

Codes expire after 10 minutes; claims are rate-limited per account (10 failures/hour).
Alexa is recognized by its `userId` instead of a token.

## 5. Device API (`/api/v1`)

Contract: `packages/core/src/api.ts`. All responses are JSON, CORS-enabled. Reads work
anonymously; writes need a device token.

| Method | Path | |
| --- | --- | --- |
| GET | `/api/v1/feed?mode=for_you&topic=&limit=&exclude=` | `DeviceBlurb[]` with `glance`, `narrator_intro`, `share_url` |
| GET | `/api/v1/blurbs/:id` | one blurb |
| POST | `/api/v1/blurbs/:id/listen` | `{ listened_ms, completed, source }` — feeds the algorithm |
| POST | `/api/v1/blurbs/:id/like` · `/save` | `{ on: boolean }` |
| POST | `/api/v1/blurbs/:id/comments` | `{ body }` |
| POST | `/api/v1/profiles/:id/follow` | `{ on: boolean }` |
| POST | `/api/v1/command` | `{ text, blurb_id }` → runs the voice grammar server-side, returns `speech` + `client_action` |
| GET | `/api/v1/me` | linked user |
| POST | `/api/v1/devices/pair/start` · `/poll` | pairing |

`/command` lets a thin client (a HUD, a car head unit, a headset) support every voice
command by just forwarding recognized text.

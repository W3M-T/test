# Poddn — product scope

> The product name lives in one constant, `BRAND` in `packages/core/src/brand.ts`.
> Spoken, it's "podden" (that's the Alexa invocation name and the voice wake word).

## One line

A network of thought. Everybody has an audience. Now you’re Poddn.
Instead of a feed of videos, you get a feed of people's thoughts.

## Who it's for, and where

Poddn is built **for the ears first and the screen second**. The main places people use it
are, in order:

1. **Smart glasses** (Ray-Ban Meta, Android XR glasses) and earbuds: the phone stays in a
   pocket and the glasses are the speaker, mic and remote.
2. **Smart speakers** (Alexa): lean-back listening at home.
3. **VR headsets** (Meta Quest browser): a big, controller-driven listening room.
4. **The phone app**: the full experience, including the visual "glass" feed, and the
   place where you set up and pair every other surface.

So every core action has to work **without looking at a screen**.

## Decisions on the open questions

| Question | Decision |
| --- | --- |
| Short thoughts, mini-podcasts, or both? | **Both in one feed, short by default (option C).** The recorder starts in *Blurb* mode (90s cap). Longer formats are one tap away. The algorithm scores long-form on whether people keep listening past the first 90 seconds (the hook), not on full completion. |
| Position as podcasting? | **No.** It's "say what you think." The UI never says "episode", "show" or "host". |
| Unit of content | A **blurb**. A reply is a blurb with a parent. A **duet** is a reply that is also shown in the main feed. |
| Monetization | Not in v1. Schema leaves room for subscriber-only visibility. |

### Formats

| Format | Length | Recorder cap |
| --- | --- | --- |
| Quick thought | 15–30 s | — |
| Blurb (default) | 30–90 s | 90 s |
| Extended thought | 2–5 min | 5 min |
| Deep dive | 5–15 min | not recordable yet (memberships later); pods max out at 5 min |

The kind is set automatically from the final duration (`kindForDuration` in core).

## Device-first principles (non-negotiable)

1. **The screen is optional.** Listening, skipping, liking, saving, following, replying
   and recording can all be done hands-free.
2. **Input priority: hardware → voice → touch.** Bluetooth media controls (the glasses'
   touchpad, earbud taps, steering-wheel buttons) map straight to the feed: *next track*
   means next blurb, *previous track* means previous blurb, *play/pause* means play/pause.
   This works because the feed **is** the system audio playlist (`expo-audio`'s
   `AudioPlaylist` with lock-screen next/previous).
3. **Voice commands use one grammar everywhere.** "next", "back", "like that", "save",
   "follow them", "who is this", "reply", "record", "play tech" all parse through the same
   `parseVoiceCommand()` in `packages/core`, used by the phone, the web/VR client and Alexa.
4. **Audio feedback instead of visual feedback.** Short earcons confirm actions, and an
   optional narrator ("Maya, on technology") announces each blurb.
5. **Use the Bluetooth mic when one is connected.** When glasses are connected, the
   recorder picks their mic automatically (`recorder.getAvailableInputs()`).
6. **Glance cards for heads-up displays.** Every blurb has a ≤ 2 line, ≤ 32 character
   per line summary (`toGlanceCard()`), used by HUD glasses, lock screens, Alexa cards
   and notifications.
7. **One pairing flow for every device.** The device shows or speaks a 6-digit code, and
   you enter it on your phone. No OAuth screens on a speaker or in a headset.
8. **Consistent loudness.** Every upload is normalized to −16 LUFS mono AAC with silence
   trimmed, because open-ear glasses speakers make volume jumps between speakers painful.

### Control map

| Input | Phone | Glasses / earbuds | Alexa | Quest (web) |
| --- | --- | --- | --- | --- |
| Next blurb | swipe up | next-track gesture | "Alexa, next" | thumbstick down / ↓ |
| Previous | swipe down | previous-track gesture | "Alexa, previous" | thumbstick up / ↑ |
| Play / pause | tap | tap | "Alexa, pause / resume" | A button / space |
| Like | double-tap / ♥ | voice: "like that" | "Alexa, tell Poddn I like this" | trigger / L |
| Who's talking | on screen | voice: "who is this" | "Alexa, ask Poddn who this is" | on screen |
| Reply | hold mic | voice: "reply" (records) | "…leave a comment …" (text) | — |
| Record | center mic | voice: "record" | — | — |

## Feature scope

### v1 (built in this repo)

**Listening**
- For You (algorithmic), Following (chronological) and Trending (24h velocity) feeds
- Vertical swipe feed with a glass overlay: speaker, topic, quote, live captions,
  waveform scrubber, actions rail
- Topic channels and full-text search across transcripts, people and topics
- Speed control (0.8×–2×), background playback, lock-screen and Bluetooth controls
- **Hands-free mode**: big-target UI, narrator, earcons and voice commands
- Transcripts on every blurb, for reading along or browsing silently

**Speaking**
- One-tap recorder with live waveform, 90s default cap and format switcher
- Review step: listen back, re-record, caption, topic (auto-suggested), anonymous toggle
- Voice replies (threaded conversations) and duets (a reply that also goes to the feed)
- Text comments as a secondary path, which Alexa uses
- **Anonymous mode**: shows "Anonymous" publicly; the author is still stored privately
  for moderation

**Accounts & usernames**
- Email one-time-code sign-in (no passwords); every account gets a valid username automatically
- Pick your username at onboarding with a live availability check and suggestions
- Rules: 3–24 letters/numbers/`_`/`.`, lowercase, must include a letter; reserved system and
  brand names (e.g. `admin`, `poddn…`) are blocked; unique case-insensitively
- Change it later from Edit profile (once every 7 days); the old `@handle` link redirects for
  90 days and can't be claimed by anyone else for 30
- Edit profile: photo (cropped square, 512px), name, username, bio, interests

**Social**
- Profiles: avatar, bio, stats, follow; tabs for blurbs, replies and saved
- Likes, saves (collections), shares (deep links to a web page that plays the blurb)
- Notifications: follows, likes, voice replies, comments, duets
- Block and report

**Platform**
- Supabase: Postgres, row-level security, auth (email one-time code), storage, realtime
- Railway worker: loudness normalization, silence trim, AAC encode, waveform peaks,
  transcription with timestamps, title and topic suggestion, moderation, ranking refresh
- Vercel: marketing site, web/VR listener, share pages, device-pairing page, the device
  API (`/api/v1/*`) and the Alexa skill endpoint
- Alexa custom skill: AudioPlayer streaming, voice intents and device-code linking
- Demo mode: every client runs with built-in sample blurbs when no backend is configured

### v2 (next)
- Live rooms (group voice conversations)
- Sign in with Apple and Google
- Siri App Intents and Android App Actions ("Hey Siri, play Poddn")
- Native Meta Wearables Device Access Toolkit module (deeper glasses integration)
- Android XR projected glance UI
- Push notification fan-out, creator analytics, collection sharing
- Spatial "thread room" in VR (replies placed around you with HRTF audio)

### v3 (monetization)
- Subscriber-only blurbs, longer recording limits, premium listening
- Creator revenue share, sponsored topic channels

### Non-goals for v1
Video. DMs. Ads. Editing tools beyond trim and re-record. Desktop recording.

## The algorithm

The key rule: **follower count is not a ranking input.** A person with 12 followers
must have a real path to 100,000 listeners.

**1. Staged distribution.** Every new blurb starts in the *emerging pool* and is
guaranteed about 50 test listens from people who like its topic. If it clears the
quality bar it moves up a tier, gets a bigger audience, and gets measured again:

| Tier | Listens so far | Needs to move up |
| --- | --- | --- |
| 0 – emerging | < 50 | quality ≥ 0.45 |
| 1 – rising | 50 – 500 | quality ≥ 0.55 |
| 2 – popular | 500 – 5,000 | quality ≥ 0.62 |
| 3 – viral | 5,000+ | — |

**2. Quality score** (0–1). Computed from per-listen behaviour, never from raw totals:

```
completion  = (completions + 5) / (listens + 10)        # smoothed: new blurbs start at 0.5
engagement  = (1.5·replays + 2·likes + 3·saves + 4·shares + 6·voice replies + 8·follows)
              / (listens + 10)
quality     = 0.65·completion + 0.35·min(1, engagement)
```

For blurbs over 90 seconds, *completion* means the listener got past the 90s hook.
Voice replies and follows are weighted highest because they're the behaviour we want:
hearing something, having a thought, and saying it.

**3. Freshness.** `score = quality · 0.5^(age / half_life)`, where the half-life is 18h
for quick thoughts and blurbs, 48h for extended thoughts and 96h for deep dives.

**4. Personalization.** Topic affinity comes from your last 30 days of completed
listens. Your score for a blurb is `score · (1 + affinity[topic])`, plus a small boost
for people you follow. Blurbs you've already finished are excluded.

**5. Feed mix.** Each page of For You is about 70% ranked, 20% emerging-pool tests and
10% exploration (topics you haven't heard yet). That keeps new voices flowing and
avoids filter bubbles.

The math lives in `packages/core/src/ranking.ts`, so it's unit-tested and documented.
The production version runs in SQL (`refresh_blurb_scores()` plus `get_feed()`), with
tests that check the two agree.

## Data model (summary)

`profiles`, `topics`, `blurbs` (audio, waveform, transcript with timestamps, kind,
parent/root/duet, anonymous, status, counters, quality/score/tier), `listens` (the
signal table), `likes`, `saves`, `collections`, `follows`, `comments`, `notifications`,
`blocks`, `reports`, `jobs` (worker queue), `device_links` + `device_tokens`.
The full schema is in `supabase/migrations`.

## Success metrics

- **Speak rate**: share of weekly listeners who post at least once (north star)
- **Reply rate**: voice replies per 100 listens
- **Long-tail reach**: share of listens going to creators with fewer than 100 followers
- **Hands-free share**: share of listening time with the screen off or on a paired device
- D1 / D7 / D30 retention, median listen-through

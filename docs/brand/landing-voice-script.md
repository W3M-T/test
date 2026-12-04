# Landing page voice: recording script

The card on poddn.com ("Tap play — this is a real blurb") currently plays a synthetic voice
(demo blurb #2, `apps/web/public/demo/02.m4a`). This is the script to record in a real voice.

**Title on the card:** Having an opinion is more valuable than having an audience.
**Topic:** Technology · **Length:** about 25–30 seconds

## Script

> I think we're entering an era where having an opinion is more valuable than having an audience.
>
> Think about it.
>
> The tools to make content are basically free now. AI can write the script, edit the video, make the thumbnail.
>
> The one thing it can't do is actually have a take.
>
> So the scarce thing isn't reach anymore. It's somebody who has thought about something long enough to say something real about it.

The captions on the card show these words in sync with the audio. If you change any wording,
send the new text with the recording so the captions match.

## Delivery

- Talk it, don't read it: like a voice note to a friend, not an ad. Small pauses are good.
- Short beat after "Think about it." and before "So the scarce thing…".
- Land the last line, then stop. No sign-off, no music, no intro.
- One take is better than a stitched one; stumbles are fine, just do another full take.

## Recording

- Quiet room with soft surfaces (a closet or car works); turn off fans and AC.
- Phone 15–20 cm from your mouth, slightly off to the side; earbuds-mic is fine too.
- iPhone **Voice Memos** or Android **Recorder** is enough. Send the original file
  (`.m4a`, `.wav` or `.mp3`), not a WhatsApp/iMessage-compressed copy.
- Leave a second of silence at the start and end; it gets trimmed.

## Where it lives

Recorded by the Poddn team and published as demo blurb **#13** (@poddn): `apps/web/public/demo/13.m4a`
(also bundled in the app). It went through the standard blurb pipeline: silence trimmed, loudness
normalised, mono AAC at 48 kbps (7.7 MB WAV → 256 KB). The caption timings live in
`packages/core/src/demo-media.json`, and the seed is marked `recorded` so `npm run demo:audio` never overwrites it.
The landing page pins this clip (`apps/web/app/page.tsx`).

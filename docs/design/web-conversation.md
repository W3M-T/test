# Web conversation: comments + voice replies

Design for comments and voice replies on the web listener (`/listen`) and pod pages (`/b/[id]`).
Written by Claude Fable 5.2 at the user's request; implemented in `apps/web/components/conversation/`.
"Shipped" and "Deferred" at the end say what was built and what wasn't.

## Decisions

- **One Conversation panel, two tabs: `Voice` and `Comments`.** The rail's Reply (mic) and Comments buttons open
  the same panel on different tabs. A reply and a comment both answer the same pod, and one surface lets the comment
  empty state point people at voice, which `docs/SCOPE.md` treats as the main path (voice replies weigh 6 in ranking).
- **Phones: bottom sheet (88dvh). Desktop (≥900px): a 420px panel docked on the right**, modal. The feed stays on the
  current pod while it's open.
- **Voice replies are capped at 60 s in the browser.** No caption, category, tags or "also share in feed". The only
  option is "Reply anonymously", and it shows only when the account can post anonymously.
- **Replies play inline as a conversation**: tap one and the rest play after it. Only one thing plays at a time.
- **Anyone can read; posting needs an account.** A comment draft survives signing in.

## Entry points

| Entry | Behaviour |
|---|---|
| Rail **Reply** (mic) | Opens Voice with focus on the mic. It doesn't start recording until you tap. Always shown (label `Reply` at 0). |
| Rail **Comments** | Opens Comments. Focus goes to the composer on desktop and to the list on touch, so the keyboard doesn't pop up. |
| Key **R** / voice "reply" | Opens Voice and starts recording after an earcon. R, Space or the button stops it. |
| Key **C** | Opens Comments. |
| Voice "record" | A new pod: goes to `/record`. Before this change it was treated the same as "reply". |
| `/b/[id]` | The same Conversation shown inline under the transcript, server-rendered first. |
| `/listen?b=<id>&c=voice` or `c=comments` | Opens the panel on load. This is the return address after logging in. |

## Panel

```
PHONE: bottom sheet                    DESKTOP (≥900px): right panel
┌──────────────────────────────┐       ┌───────────────┬──────────────────┐
│ (av) @maya · "Bedtime wins" ✕│       │               │ Replying to   ✕  │
│ [ Voice · 3 ][ Comments · 12]│       │   orb + card  │ (av) @maya       │
├──────────────────────────────┤       │   stay put    │ [Voice·3][Cmts·12]│
│ ▶ Play conversation · 1:42   │       │               ├──────────────────┤
│ (you) Your reply · Processing│       │               │ list (scrolls)   │
│ ▶ (av) @sam · 0:24 · 2h    ⋯ │       │               │                  │
│ ▶ (av) Anonymous · 0:41 · 1h⋯│       │               ├──────────────────┤
├──────────────────────────────┤       │               │ mic or composer  │
│      ( 🎙 )  Reply with voice │       │               │                  │
└──────────────────────────────┘       └───────────────┴──────────────────┘
```

- **Voice: oldest first.** That's how `get_replies` returns them (forward `p_after` cursor). Your own replies that
  are still processing are pinned at the top.
- **Comments: newest first.** That's how `get_comments` returns them (`p_before` cursor). A comment you send goes on
  top straight away.
- **One level deep.** "Open pod" on a reply goes to `/b/<reply>`, which has its own conversation.
- **Counts.** `reply_count` only goes up once a reply is ready, so it's never bumped early. `comment_count` isn't
  lowered when moderation hides a comment, so once the whole list has loaded the panel counts the list instead.

## Recording a voice reply

| State | Shows |
|---|---|
| idle | Mic and "Reply with your voice" |
| requesting | "Allow the microphone…" (whatever is playing pauses) |
| recording | Stop button with a level ring, `0:07 / 1:00`. The clock turns amber for the last 10 s; it stops itself at 60 s |
| review | Play the take, `Post reply`, `Redo`, and "Reply anonymously" if allowed |
| posting | `Posting…` |
| posted | Back to idle; a "Your reply · Processing…" row appears, playable from the local recording |

- After posting, the app checks the reply's status (every 3 s for 2 min, then every 15 s). When it's `ready` it
  fetches the card and puts it in its place in the list. `held`, `failed` and `removed` use the wording from
  `lib/pending.ts`.
- `get_replies` only returns `ready` replies, so when the panel opens it also looks up your own not-yet-live replies
  to this pod (allowed by `blurbs_read_own`).
- Errors: mic blocked, missing or busy (`micError`); browser can't record (offers "Write a comment"); under 3 s; too
  many posts (30 an hour, shared with pods); offline (the take is kept and Post is safe to retry: `create_blurb` is
  idempotent); "You can't reply to that pod."; unfinished profile.
- While the panel is open the feed doesn't move on to the next pod when one ends. Recording pauses all playback.

## Comments

- Pinned composer, 500-character limit. A counter appears from 400 characters. Enter sends on desktop; Shift+Enter
  adds a new line.
- A sent comment appears right away marked "Sending…". If it fails it stays, marked "Couldn't send", with Retry and
  Discard.
- RLS only accepts `source = 'app'` from clients (`20261204000002_public_launch_hardening.sql`), so the browser sends
  `app`.
- Moderation runs after a comment is posted. About 8 s after you send one, the app checks whether it was hidden. If
  it was, it's dimmed with "Hidden by moderation. Only you can see this."
- Delete is open to the comment's author and the pod's author (RLS). It's checked with `.select('id')` because a
  delete that RLS refuses doesn't return an error.
- Report uses `ReportSheet target="comment"`. Block uses `BlockSheet`, and that person's comments disappear from the
  list.
- If you're replying to your own anonymous pod, a note warns that comments show your @username.

## Signed out

- Reading is open: `get_replies` and `get_comments` are granted to `anon`.
- The voice dock shows Log in / Join free. A recording can't survive a redirect, so there's no recording before
  signing in.
- You can type a comment. Pressing Send asks you to log in, and the draft is kept in `sessionStorage` per pod. The
  login link returns to `/listen?b=<id>&c=comments`.

## Accessibility and hands-free

- Dialog with a focus trap. Escape closes; while recording, Escape stops and goes to review, so nothing is lost
  silently. Tabs use `role="tablist"` and arrow keys. Recording states are announced in one `aria-live` region.
- Gamepad input is ignored while the panel is open, so it doesn't move the feed underneath.
- Hands-free: "reply" → panel opens on Voice and the pod pauses → wait until the speech recogniser lets go of the mic
  → earcon → recording starts. It stops on the button or key, at 60 s, or after 2 s of silence once 3 s have been
  recorded (silence only stops recordings started by voice). Then press V and say "send" or "cancel" (the voice
  grammar's `reviewing` context).

## Backend notes (from the design review)

1. Deleting your own comment works under RLS; it relies on Supabase's default table grants.
2. `get_replies` doesn't return your own reply while it's processing; the client works around this (see above).
3. Two stacked `Sheet`s both closed on one Escape. Fixed with a sheet stack, so only the top sheet closes.
4. Replies and comments create notifications in the database, but the web has no notifications screen, so someone
   who only uses the web never learns they got a reply. **Recommended next step:** a bell in `AuthNav` backed by
   `get_notifications`.
5. `comment_count` drifts: it isn't lowered when a comment is hidden or filtered by a block.
6. Web comments are stored as `source = 'app'`. Widen the insert policy if analytics needs to tell web apart.
7. The 60 s reply cap is only enforced in the browser.

## Shipped vs deferred

Shipped in this change: everything above, except:
- Saying "done" in the middle of a recording. That needs speech recognition running alongside MediaRecorder, which
  isn't reliable in mobile browsers. Silence detection stands in for it.
- The web notifications bell (note 4).

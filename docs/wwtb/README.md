# WWTB — What We Talkn About

A private weekly topic board for the Poddn podcast team, planned for **wwtb.poddn.com**. It is a separate app from poddn.com: its own project, database and login.

| File | What it is |
| --- | --- |
| [`SPEC.md`](SPEC.md) | The scope and build brief: rules, screens, data, security, edge cases and acceptance checks. Start here. |
| [`design/`](design/) | The approved screens in the Poddn look. `*.jpg` are screenshots, `*.dc.html` are the design source, `wwtb-design.css` is the shared stylesheet and holds the design tokens. |

## Screens

| Screenshot | Screen |
| --- | --- |
| `design/Main.jpg` | Sign in |
| `design/Board.jpg` | Board, open week (phone) |
| `design/AddTopic.jpg` | Add a topic |
| `design/Select.jpg` | Board, selecting on Monday |
| `design/Rundown.jpg` | Rundown |
| `design/Past.jpg` | Past weeks |
| `design/BoardDesktop.jpg` | Board on a laptop |
| `design/Admin.jpg` | Admin (roster and codes) |

All names, topics and times in the designs are sample content. The admin email shown in `Admin.dc.html` is a placeholder (`admin@example.com`). The real admin email is supplied at deploy time as `ADMIN_EMAIL` and is never committed.

## Status

Scope and design are written; the app itself is built in `apps/wwtb` by a separate change. Nothing is deployed: no Vercel project, Supabase project or DNS record exists yet.

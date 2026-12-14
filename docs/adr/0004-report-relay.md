# In-app reports go through a write-only relay

A rider can send a short report from the app: 回報問題 on the map opens a
form, and the text, the app version and the name of the screen it was opened
from reach the developer as an email. The owner decided this on 2026-12-13
(#133).

The app has no server of its own (ADR-0002), and the repo and its builds are
public. Whatever the app holds ships to every rider, so the send path must
not need a mail password or an email API key inside the app, and must not
show the developer's address to the rider.

## Decision

The app's Rust side posts the report as JSON to one Vercel Function at
`https://report.snugglykit.com/api/report`, kept in this repo under `relay/`.
The function checks the fields, sends one email through Resend's REST API to
the one verified recipient in its environment, and stores nothing. The
Resend key and the recipient live only in the function's environment
variables. The webview's CSP does not change, since Rust makes the request.

A report carries only the rider's text, the app version and the screen name;
no phone model, system version or position.

Amended 2026-12-14 (#154): a report also carries its kind, 問題回報 or
功能建議, and, only when the rider types one, a phone model. The app still
reads nothing from the phone itself: no model, system version or position.
The phone model stays in the developer's email; an issue made from a report
names the device only in general terms, since the repo is public.

ADR-0002 still holds for bus data: the app reads the bus website directly,
with no server between them. The relay carries reports only.

## Considered options

- `mailto:`. Shows the developer's address and needs a mail app set up on
  the phone.
- A form service such as Web3Forms. Its free plan rejects server-side
  calls, per its docs, and its access key would ship in the app.
- SMTP credentials in the app. Anyone who unpacks a public build could send
  mail as the developer.
- A crash and feedback SDK such as Sentry or Instabug. Collects device data
  by default, which the report promises not to send, and adds a dependency
  for one form.
- Reading the phone model with `tauri-plugin-os` behind an opt-in box
  (#154). Adds a plugin and puts device data the rider did not write into
  the report; a typed, optional field gives the same help without either.

## Consequences

- The relay is a second deployable, outside the app's release. The owner
  deploys it to Vercel; `relay/README.md` lists the steps and variables.
- Anyone can post to the relay's URL. It sends only to the one recipient and
  limits the text to 4000 characters, so the worst abuse is unwanted mail to
  the developer. Rate limits can be added on Vercel if that happens.
- The text limit (4000 characters) and the screen name limit (64) live in
  two places, `report.rs` and `relay/api/report.ts`, each checked by its own
  tests; `relay/README.md` lists the pairs. The form reads the text limit
  from `app_info`, so the UI and Rust agree.
- The email wraps the text in `<issue>` tags for agents that read it, and
  the relay turns any such tag inside the text into full-width brackets.
  It also strips invisible format characters, accepts only a semantic
  version, and flattens the screen name to one line without `<` `>`, since
  those two fields sit outside the wrapper.

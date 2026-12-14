# Report relay

One Vercel Function, `api/report.ts`, that turns a rider's in-app report into
an email through Resend. It stores nothing and sends only to `REPORT_TO`. The
app posts to it from Rust (`src-tauri/src/report.rs`); `docs/adr/0004-report-relay.md`
says why it exists.

## Request

`POST /api/report` with JSON `{ "text", "version", "screen", "kind",
"model" }`. `text` is not blank and at most 4000 characters. `version` and
`screen` are not blank and at most 64 characters, and `version` is a semantic
version such as `0.1.0`. `kind` is `problem` or `suggestion`; a body without
it is a problem, as released apps send none. `model` is the phone model the
rider typed, a string of at most 64 characters; a missing `model`, or one
left blank once cleaned as the screen name is (below), means none.

The limits come in pairs that must match, one on each side:

| Relay (`api/report.ts`) | App (`src-tauri/src/report.rs`) | App side |
|---|---|---|
| `TEXT_MAX_CHARS` 4000 | `TEXT_MAX_CHARS` | Refuses longer text; the form's field takes no more |
| `FIELD_MAX_CHARS` 64 | `SCREEN_MAX_CHARS` | Cuts a longer screen name to 64 characters |
| `FIELD_MAX_CHARS` 64 | `MODEL_MAX_CHARS` | Refuses a longer phone model; the form's field takes no more |

The kind's wire values and names also come in pairs:

| Relay (`api/report.ts` `KIND_NAMES`) | App | Name shown |
|---|---|---|
| `problem` | `ReportKind::Problem` (`report.rs`); `KINDS` in `src/lib/Report.svelte` | 問題回報 |
| `suggestion` | `ReportKind::Suggestion` (`report.rs`); `KINDS` in `src/lib/Report.svelte` | 功能建議 |

The email puts the rider's text between `<issue>` and `</issue>`. Any
`<issue>` or `</issue>` tag inside the text, in any case, has its angle
brackets turned into full-width ＜ ＞, so the text cannot close the wrapper.
Other `<` in the text, as in `<5分`, stays as typed. Invisible format characters (Unicode `Cf`, such as zero-width spaces) are
removed first, so they cannot hide a tag. The screen name, which sits outside
the wrapper, becomes one plain line: format characters removed, control
characters turned into spaces, and every `<` `>` made full-width. The phone
model is cleaned the same way.

The subject is `桃吧 問題回報` or `桃吧 功能建議`. The line after the wrapper
names the app version, the kind, the phone model when there is one, and the
screen.

| Answer | When |
|---|---|
| 200 | Resend accepted the email |
| 400 | The body is not JSON or a field fails the checks above |
| 405 | Any method but POST |
| 500 | An environment variable below is missing |
| 502 | Resend did not answer 2xx, or could not be reached |

The answer has no body, so it never shows the key or the recipient.

## Environment variables

Set them in the Vercel project, never in this repo.

| Name | Value |
|---|---|
| `RESEND_API_KEY` | A Resend API key with sending access only |
| `REPORT_DOMAIN` | The domain verified in Resend; mail comes from `report@` it |
| `REPORT_TO` | The one address that receives reports |

## Deploy

The relay is the Vercel project `taoba-report`, deployed from this folder with
the Vercel CLI. It is not connected to GitHub, so a merge does not deploy it:
after any change under `relay/`, run from this folder, with Node 22 or newer,

```sh
npx vercel deploy --prod
```

Deploy the relay before any app release that sends `kind` or `model`. An
older relay drops fields it does not know without an error, so every email
would read 桃吧 問題回報 and lose the phone model.

`vercel link --project taoba-report` connects a fresh checkout first; it
writes `.vercel/` and a short-lived token in `.env.local`, both ignored by
`relay/.gitignore`.

The project has the three environment variables above for Production and the
domain `report.snugglykit.com`. The app posts to
`https://report.snugglykit.com/api/report` (`REPORT_URL` in `report.rs`).
`REPORT_DOMAIN` is verified in Resend with its SPF and DKIM records.

`.vercelignore` keeps the test file and this README out of the deployment.

## Test

`npx vitest run relay` from the repo root. `scripts/gate.sh` runs it with the
rest, and lints and type-checks `api/report.ts`.

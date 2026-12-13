# Report relay

One Vercel Function, `api/report.ts`, that turns a rider's in-app report into
an email through Resend. It stores nothing and sends only to `REPORT_TO`. The
app posts to it from Rust (`src-tauri/src/report.rs`); `docs/adr/0004-report-relay.md`
says why it exists.

## Request

`POST /api/report` with JSON `{ "text", "version", "screen" }`. `text` is not
blank and at most 4000 characters. `version` and `screen` are not blank and
at most 64 characters, and `version` is a semantic version such as `0.1.0`.

The limits come in pairs that must match, one on each side:

| Relay (`api/report.ts`) | App (`src-tauri/src/report.rs`) | App side |
|---|---|---|
| `TEXT_MAX_CHARS` 4000 | `TEXT_MAX_CHARS` | Refuses longer text; the form's field takes no more |
| `FIELD_MAX_CHARS` 64 | `SCREEN_MAX_CHARS` | Cuts a longer screen name to 64 characters |

The email puts the rider's text between `<issue>` and `</issue>`. Any
`<issue>` or `</issue>` tag inside the text, in any case, has its angle
brackets turned into full-width ＜ ＞, so the text cannot close the wrapper.
Other `<` in the text, as in `<5分`, stays as typed. Invisible format characters (Unicode `Cf`, such as zero-width spaces) are
removed first, so they cannot hide a tag. The screen name, which sits outside
the wrapper, becomes one plain line: format characters removed, control
characters turned into spaces, and every `<` `>` made full-width.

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

1. Create a Vercel project from this repo with **Root Directory** `relay` and
   framework preset **Other**. There is no build step and no dependency.
2. Set the three environment variables above for Production.
3. Add the domain `report.snugglykit.com` to the project and point its DNS
   record at Vercel as the dashboard shows. The app posts to
   `https://report.snugglykit.com/api/report` (`REPORT_URL` in `report.rs`).
4. Verify `REPORT_DOMAIN` in Resend (SPF and DKIM records) before the first
   report.

`.vercelignore` keeps the test file and this README out of the deployment.

## Test

`npx vitest run relay` from the repo root. `scripts/gate.sh` runs it with the
rest, and lints and type-checks `api/report.ts`.

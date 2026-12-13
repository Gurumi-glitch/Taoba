# Report relay

One Vercel Function, `api/report.ts`, that turns a rider's in-app report into
an email through Resend. It stores nothing and sends only to `REPORT_TO`. The
app posts to it from Rust (`src-tauri/src/report.rs`); `docs/adr/0004-report-relay.md`
says why it exists.

## Request

`POST /api/report` with JSON `{ "text", "version", "screen" }`. `text` is not
blank and at most 4000 characters, the same limit the app's `send_report`
command checks. `version` and `screen` are not blank and at most 64
characters.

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

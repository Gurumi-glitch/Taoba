# The Taoyuan bus website API is the only data source

The app reads ETAs, schedule changes and change reasons from the internal API
behind `https://ebus.tycg.gov.tw/ibusWeb/`, the bus website Taoyuan relaunched
on 2026-12-09. The API is undocumented and needs the `csrftoken` cookie flow,
but on 2026-12-10 it returned live ETAs (`stopArrivals`, `routeLive`) and
per-trip change reasons (`ttChange`, such as `駕駛臨時急事`). Live samples are in
`samples/`.

## Considered options

- TDX (the national transport data platform). Its v2 and v3 City Bus APIs
  have no endpoint added for the relaunch. The Taoyuan traffic bureau says
  TDX receives data from the new system, but nobody has confirmed that it
  carries the website's AI arrival estimate. TDX has no field for change
  reasons. Signup required a service organization and a payment method, and
  the owner declined both.

## Consequences

The site can change its API without notice. All site access sits in one Rust
client module, so a change is a one-module fix.

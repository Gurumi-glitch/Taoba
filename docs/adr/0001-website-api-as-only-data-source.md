# The Taoyuan bus website API is the only data source

The app reads ETAs, Trip changes and their reasons from the internal API
behind `https://ebus.tycg.gov.tw/ibusWeb/`, the bus website Taoyuan relaunched
on 2026-12-09. The API is undocumented and needs the `csrftoken` cookie flow.
On 2026-12-10 it returned live ETAs (`stopArrivals`, `routeLive`) and the
reason for each Trip change (`ttChange`, such as `駕駛臨時急事`). Live samples
are in `samples/`.

## Considered options

- TDX, the national transport data platform. Its v2 and v3 City Bus APIs
  have no endpoint added for the relaunch. The Taoyuan traffic bureau says
  TDX receives data from the new system. Nobody has confirmed that TDX
  carries the website's AI arrival estimate. TDX has no field for Trip change
  reasons. Signup required a service organization and a payment method, and
  the owner declined both.

## Consequences

The site can change its API without notice. One Rust module, the ebus client,
holds all site access, so an API change is a one-module fix.

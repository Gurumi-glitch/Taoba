# How do Rust types reach TypeScript? (issue #13)

Researched 2026-12-10. Sources: crates.io API, GitHub (gh CLI), crate READMEs and
release notes, and three throwaway crates built locally with rustc 1.100.0
(sources in `scratchpad/exp/{tsrs,spec,tsp}`). "Verified" means I ran it;
"unverified" means I did not.

## Recommendation

Generate the types from Rust, with **ts-rs 12.0.1**. Commit the generated file
and have CI check it. Keep the one hand-written module that calls
`invoke<T>("cmd", args)` for each command, and drop runtime schema parsing
(zod/valibot) for invoke results.

Why:

1. **The data is ours.** The frontend and the Rust backend ship in one binary,
   so they can never run at different versions. The only way the types can
   drift is a stale generated file, and a CI diff check catches that. A zod
   schema would be a second, hand-kept copy of the Rust types, and it can drift
   too.
2. **It is stable.** ts-rs is at a 12.x stable release (2026-01-31) and has no
   Tauri coupling. tauri-specta is still an RC (`=2.0.0-rc.30`, 2026-12-09).
   Its maintainer says the API "is not frozen" and that breaking items remain
   (#166, #220). It also forces `=` pins on specta and specta-typescript, and
   it needs Rust 1.95 or newer.
3. **It adds no runtime layer.** ts-rs only emits `type` declarations.
   tauri-specta replaces `tauri::generate_handler!` with its own `Builder`. It
   also generates a `commands` wrapper plus about 70 lines of event runtime that
   use `as unknown` casts and `any`. Those break the project's no-`as` rule, so
   the file would need a lint exclusion.
4. **The app has few commands.** Writing `invoke` by hand for a handful of
   commands costs little. tauri-specta's main extra, typed command names and
   argument keys, matters more once there are many commands.

You must guard ts-rs's two silent failures, both verified below. Set
`TS_RS_LARGE_INT = "number"` or keep `u64` out of IPC types, and write the ETA
enum so serde can serialize it. Then add one Rust test that serializes every
`Eta` variant.

**When to pick tauri-specta instead:** if the command list grows, or if you
want the export itself to fail on a bad shape. Specta refuses to export `u64`
and invalid internally tagged enums (verified). If you adopt it, pin it exactly
and expect churn when 2.0 lands.

**Project rule conflict:** coding-standards.md:131 says "Values returned by
Tauri `invoke` are parsed in one module into named types". With generated types,
that module types the call as `invoke<Eta[]>(...)` and does not parse.
`invoke<T>` is an unchecked generic, so it is effectively a cast. The rule
should be reworded to "typed in one module with the generated types; no runtime
parsing, because the data comes from our Rust". This is the user's call.

## Comparison

| | ts-rs | specta + tauri-specta | hand-written TS + zod/valibot |
|---|---|---|---|
| Latest | 12.0.1, 2026-01-31, stable | specta 2.0.0-rc.29 (2026-12-08), specta-typescript 0.0.16, tauri-specta 2.0.0-rc.30 (2026-12-09) | zod 4.6.7 / valibot 1.6.0 (npm, no deps) |
| Repo activity | pushed 2026-12-04, 1975 stars, 22 open issues | pushed 2026-12-09/10, 827/665 stars, 1 open issue | n/a |
| Tauri 2.13 | independent of Tauri | requires `tauri >=2.13, <3.0.0-beta`; **verified** to build and export against `tauri =2.13.0` | independent |
| MSRV | 1.78 | 1.95 | n/a |
| ETA enum, adjacent tag (`tag="kind", content="value"`) | `{ "kind": "minutes", "value": number } \| { "kind": "arriving" } \| ...` (verified) | the same union (verified) | written by hand |
| `tag="kind"` + `Minutes(u32)` (invalid in serde) | **emits a bogus type** `{ "kind": "minutes" } & number`, with no error (verified) | **export error**: "payload cannot be merged with an internal tag" (verified) | n/a |
| `Option<T>` field | `plate: string \| null` | `plate?: string \| null` with `specta_serde::Format` (looser; `PhasesFormat` gives the exact serialize shape) | by hand |
| `struct RouteId(String)` | `type RouteId = string` (not branded) | `type RouteId = string` | by hand |
| `chrono::DateTime<Utc>` | `string` (feature `chrono-impl`) | `string` (feature `chrono04`) | by hand |
| `u64` | **`bigint` by default**. JSON from invoke gives a `number`, so the type is wrong. Override with `TS_RS_LARGE_INT` | **export error** (BigInt Forbidden) unless overridden (verified) | by hand |
| Typed `invoke` | no; you write `invoke<T>("name", args)` | yes; generated `commands.getEta(routeId)` with keys taken from Tauri's metadata | no |
| Runtime layer | none | `tauri_specta::Builder` replaces `generate_handler!`; the generated runtime uses `as`/`any` | schema objects plus parse calls |
| When the .ts is written | `cargo test` (one generated test per `#[ts(export)]`) | whenever you call `builder.export(...)`: README shows `#[cfg(debug_assertions)]` at app start; a `#[test]` also works (verified) | n/a |
| Clean build (deps only, -j4, includes serde+chrono) | 3.8 s | specta alone 4.8 s; tauri + tauri-specta test build 48 s (Tauri dominates; tauri-specta's own share not measured) | 0 Rust; small JS bundle |

## Evidence

### Maintenance and Tauri 2.13

- crates.io: ts-rs 12.0.1 was published 2026-01-31, with 11.1.0 on 2025-10-14.
  [crates.io/crates/ts-rs](https://crates.io/crates/ts-rs)
- tauri-specta rc.30 depends on `tauri >=2.13, <3.0.0-beta`,
  `specta =2.0.0-rc.29` and `specta-serde ^0.0.16`. It has a default `v2`
  feature that pins Tauri 2.x through `tauri-specta-pin`.
- rc.30 release notes: "Tauri 2.13 publishes metadata about each command ...
  `collect_commands!` now builds the bindings from it". Commands no longer
  need `#[specta::specta]`. The notes also say "Regenerate your bindings and
  commit them".
  [release v2.0.0-rc.30](https://github.com/specta-rs/tauri-specta/releases/tag/v2.0.0-rc.30)
- Maintainer on RC status (2026-07): "the RC is not frozen ... pin exactly
  (`=2.0.0-rc.X`)". The remaining blockers are #166, #169, #170 and #220.
  [tauri-specta#247](https://github.com/specta-rs/tauri-specta/issues/247)
- specta rc.29: "Every crate now declares `rust-version = "1.95"`". Feature
  flags were renamed (for example `chrono` became `chrono04`) and the old names
  were removed without aliases. This is an example of RC churn.
  [specta release v2.0.0-rc.29](https://github.com/specta-rs/specta/releases/tag/v2.0.0-rc.29)
- tauri-specta has 1 open issue (#88, a starter template, from 2024). No open
  Tauri 2.x compatibility issues.
- Tauri 3.0.0-alpha.6 exists (2026-11-06). Its support in tauri-specta is
  experimental, and that alpha cannot collect commands.

### Enum shapes (verified locally)

Serde itself rejects internal tagging on a newtype variant that holds a
primitive. Serializing it fails at runtime:
`"cannot serialize tagged newtype variant EtaInternal::Minutes containing an integer"`.
So `#[serde(tag = "kind")]` with `Minutes(u32)` cannot work. Use either:

- `#[serde(tag = "kind", content = "value", rename_all = "camelCase")]`.
  The wire looks like `{"kind":"minutes","value":5}`, but
  `Scheduled { time }` nests as `{"kind":"scheduled","value":{"time":"16:03"}}`.
- `#[serde(tag = "kind", rename_all = "camelCase")]` with struct variants
  `Minutes { value: u32 }` and `Scheduled { time: String }`. This gives the
  flat union
  `{ kind: "minutes"; value: number } | ... | { kind: "scheduled"; time: string }`
  (verified with tauri-specta). It matches the coding standard's example most
  closely, so it is the suggested shape.

### Build integration and CI

- ts-rs: "When running `cargo test` ... exported to `bindings/`". The
  directory is set by `TS_RS_EXPORT_DIR` (default `./bindings`, relative to the
  crate). It can be set in `.cargo/config.toml` `[env]`.
  `#[ts(export_to = "bindings.ts")]` on every type puts them all in one file
  (verified). [ts-rs README](https://github.com/Aleph-Alpha/ts-rs#readme)
- CI for either tool: run the export (`cargo test`), then
  `git diff --exit-code <bindings path>`. Not tried in a CI runner
  (unverified there, but it is plain git).
- tauri-specta: the README calls `builder.export(Typescript::default(), "../src/bindings.ts")`
  under `#[cfg(debug_assertions)]` in `main`, so the file is rewritten on every
  `tauri dev`. rc.30 says "An unchanged single-file export no longer rewrites
  the file", so dev servers do not reload. For CI, put the export in a
  `#[test]` (verified that it works).
- Unverified: whether ts-rs removes stale files when a type is deleted. With
  a single `export_to` file this does not matter.

### Runtime parsing

- Tauri's `invoke<T>` is generic and does no checking (it is typed in
  @tauri-apps/api 2.13.0). Generated `T` is correct by construction, as long
  as the generated file matches the Rust code, which CI enforces.
- A zod/valibot schema re-describes the Rust types by hand and can drift from
  them silently. It only adds safety against a mismatched frontend/backend
  version, and that cannot happen in a single bundled Tauri app.
- The website's own data, which really is from outside, is parsed in Rust
  (serde). So the "outside data" boundary is on the Rust side, not at invoke.

### Weight

- ts-rs has 2 normal deps (ts-rs-macros, thiserror). Optional features add
  chrono and others. Its dependency tree is small (see table).
- specta-typescript depends only on specta. tauri-specta adds heck,
  serde_json, thiserror and its macros. rc.30 says its macro crate dropped
  `darling` (fresh build went from 3.0 s to 1.3 s, per the release notes).
- Compared with Tauri's own clean build (most of the 48 s), both are noise.

## Pitfalls

- ts-rs maps `u64`/`i64` to `bigint` by default (README env table,
  `TS_RS_LARGE_INT`). Values that arrive through JSON are `number`, so this is
  silently wrong. Specta errors instead: [BigInt Forbidden](https://docs.rs/specta-typescript/latest/specta_typescript/struct.Error.html#bigint-forbidden).
- ts-rs emits an invalid type for internally tagged newtype variants instead
  of failing (verified). Serde fails only when that variant is serialized at
  runtime, so test every variant.
- ts-rs warns on unsupported serde attributes, but does not fail. See
  [ts-rs serde compatibility](https://github.com/Aleph-Alpha/ts-rs#serde-compatibility).
  The open issue "Panic On Unknown Serde Attribute" asks for failing.
- specta `Format` makes `Option` fields optional (`x?: T | null`) even though
  Rust always serializes the key. This is safe but loose. See specta rc.29
  notes, line "an `Option` field is now **optional**".
- tauri-specta: `.commands(..)` must come before `.invoke_handler()`.
  `mount_events` returns a `Result`; ignoring it makes the first emit panic
  (rc.30 upgrade notes).
- tauri-specta's generated file contains `as unknown`, `any` and unused event
  helpers (verified output). Exclude it from lint.
- Newtype ids become plain `string` aliases in both tools, with no branding.
  `RouteId` and `StopId` stay interchangeable in TS.

## Cut list

- Zod/valibot at the invoke boundary: no failing case justifies it, since the
  data comes from our own Rust.
- tauri-specta's events, TanStack Query and mocks: nothing asks for them.
